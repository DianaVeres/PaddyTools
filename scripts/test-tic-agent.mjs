import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const branch = 'codex/prueba-agente';
const head = 'a'.repeat(40);
const origin = 'https://gestion-unificada.paddygestion.workers.dev';
const files = {
  'app/orden-fabricacion/page.tsx': 'const title = "Fabricación";\n',
  'app/api/manufacturing-orders/route.ts': 'const prefix = "OF";\n',
};
const calls = [
  ['buscar_archivos', { query: 'orden fabricacion' }],
  ['leer_archivo', { path: '.env.local', start: 1, end: 9 }],
  ...Object.keys(files).map((path) => [
    'leer_archivo',
    { path, start: 1, end: 9 },
  ]),
];
const edits = [
  {
    path: 'app/orden-fabricacion/page.tsx',
    before: '"Fabricación"',
    after: '"Producción"',
  },
  {
    path: 'app/api/manufacturing-orders/route.ts',
    before: '"OF"',
    after: '"ORD"',
  },
];
let admin = false;
let githubCalls = 0;
let modelCalls = 0;
let readCount = 0;
let answerEdits = edits;
const config = { OPENAI_API_KEY: 'test-model', GITHUB_TOKEN: 'test-github' };

function modules(path, mocks = {}) {
  const { outputText } = ts.transpileModule(readFileSync(path, 'utf8'), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2023,
    },
  });
  const exports = {};
  runInNewContext(outputText, {
    exports,
    require: (id) => mocks[id],
    fetch: mockFetch,
    atob,
    TextDecoder,
    AbortSignal,
    Error,
  });
  return exports;
}

function mockFetch(url, options) {
  const { hostname, pathname, searchParams } = new URL(url);
  if (hostname === 'api.github.com') {
    githubCalls++;
    assert.equal(options.method, 'GET');
    assert.equal(options.headers.Authorization, 'Bearer test-github');
    const gitPath = pathname.replace('/repos/DianaVeres/PaddyTools', '');
    if (gitPath === '/git/ref/heads/' + encodeURIComponent(branch))
      return Response.json({}, { status: 404 });
    if (gitPath === '/git/ref/heads/main')
      return Response.json({ object: { sha: head } });
    if (gitPath === '/git/trees/' + head) {
      assert.equal(searchParams.get('recursive'), '1');
      return Response.json({
        truncated: false,
        tree: [...Object.keys(files), '.env.local'].map((path) => ({
          type: 'blob',
          path,
        })),
      });
    }
    const path = gitPath.replace('/contents/', '');
    assert.ok(Object.hasOwn(files, path), path);
    assert.equal(searchParams.get('ref'), head);
    const bytes = Buffer.from(files[path]);
    readCount++;
    return Response.json({
      type: 'file',
      encoding: 'base64',
      sha: 'b'.repeat(40),
      size: bytes.length,
      content: bytes.toString('base64'),
    });
  }

  assert.equal(hostname, 'api.openai.com');
  assert.equal(options.headers.Authorization, 'Bearer test-model');
  const body = JSON.parse(options.body);
  assert.equal(body.store, false);
  assert.equal(body.tools.length, 2);
  assert.ok(!JSON.stringify(body).includes('test-github'));
  const step = modelCalls++;
  if (step > 0) {
    const result = JSON.parse(body.input.at(-1).output);
    if (step === 1)
      assert.deepEqual(result.paths, ['app/orden-fabricacion/page.tsx']);
    if (step === 2) assert.match(result.error, /ruta no está disponible/);
    if (step >= 3) assert.equal(result.content, files[calls[step - 1][1].path]);
  }
  if (step < calls.length) {
    const [name, args] = calls[step];
    return Response.json({
      output: [
        {
          type: 'function_call',
          call_id: 'call_' + step,
          name,
          arguments: JSON.stringify(args),
        },
      ],
    });
  }
  return Response.json({
    output: [
      {
        type: 'message',
        content: [
          {
            type: 'output_text',
            text: JSON.stringify({
              answer: 'Propuesta para dos archivos.',
              edits: answerEdits,
            }),
          },
        ],
      },
    ],
  });
}

const repository = modules('lib/tic-agent-repository.ts');
const api = modules('app/api/tic/agent/route.ts', {
  'next/server': { NextResponse: Response },
  'cloudflare:workers': { env: config },
  '@/lib/auth': { getSessionUser: () => ({ email: 'admin@example.com' }) },
  '@/lib/module-permissions': { isPermissionsAdmin: () => admin },
  '@/lib/tic-agent-repository': repository,
});

const post = (values = {}, requestOrigin = origin) =>
  api.POST({
    headers: new Headers({
      origin: requestOrigin,
      'content-type': 'application/json',
    }),
    nextUrl: new URL(origin),
    json: () => ({
      prompt: 'Revisa la orden de fabricación',
      branch,
      ...values,
    }),
  });

assert.equal((await post()).status, 403);
admin = true;
assert.equal((await post({}, 'https://other.example')).status, 403);
assert.equal((await post({ branch: 'main' })).status, 400);
assert.equal(githubCalls + modelCalls, 0);

let response = await post();
assert.equal(response.status, 200, await response.clone().text());
assert.match(response.headers.get('cache-control'), /no-store/);
let data = await response.json();
assert.deepEqual(data.files, Object.keys(files));
assert.equal(data.proposals.length, 2);
assert.equal(data.proposals[0].content, 'const title = "Producción";\n');
assert.equal(data.proposals[1].content, 'const prefix = "ORD";\n');
assert.equal(data.proposals[0].sha, 'b'.repeat(40));
assert.equal(readCount, 2);
assert.equal(githubCalls, 5);

answerEdits = [edits[0], { ...edits[1], before: 'Texto que nunca se leyó' }];
modelCalls = 0;
response = await post();
assert.equal(response.status, 200, await response.clone().text());
data = await response.json();
assert.deepEqual(data.proposals, []);
assert.deepEqual(data.rejected, [edits[1].path]);

for (const path of [
  '.github/workflows/validate.yml',
  'app/../.env',
  'lib/secrets.ts',
  'public/data.json',
])
  assert.equal(repository.isAgentSource(path), false, path);
const repeated = { path: 'app/test.ts', sha: head, content: 'abc abc' };
const ambiguous = repository.buildAgentProposals(
  [{ path: repeated.path, before: 'abc', after: 'xyz' }],
  new Map([[repeated.path, repeated]]),
  new Map([[repeated.path, [repeated.content]]]),
);
assert.equal(ambiguous.proposals.length, 0);
assert.equal(ambiguous.rejected[0], repeated.path);

console.log(
  'Agente TIC: lectura de una revisión, permisos, propuestas de varios archivos y rechazo de cambios inválidos verificados.',
);
