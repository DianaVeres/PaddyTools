import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const source = readFileSync('app/api/tic/github/route.ts', 'utf8');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
  },
});
const api = {};
let admin = false;
let created = false;
let calls = 0;
const original = 'a'.repeat(40);
const updated = 'b'.repeat(40);
let current = original;
const mocks = {
  'next/server': { NextResponse: Response },
  'cloudflare:workers': { env: { GITHUB_TOKEN: 'test-only' } },
  '@/lib/auth': { getSessionUser: () => ({ email: 'test@example.com' }) },
  '@/lib/module-permissions': { isPermissionsAdmin: () => admin },
};
function github(url, init) {
  calls++;
  const { pathname, search } = new URL(url);
  if (pathname.endsWith('/git/ref/heads/main'))
    return Response.json({ object: { sha: original } });
  if (pathname.includes('/git/ref/heads/codex'))
    return Response.json({}, { status: created ? 200 : 404 });
  if (pathname.endsWith('/git/refs')) {
    assert.equal(JSON.parse(init.body).ref, 'refs/heads/codex/prueba');
    created = true;
    return Response.json({});
  }
  assert.ok(pathname.endsWith('/contents/test.ts'));
  if (init.method === 'PUT') {
    const body = JSON.parse(init.body);
    assert.equal(body.branch, 'codex/prueba');
    assert.equal(Buffer.from(body.content, 'base64').toString(), 'acción');
    if (body.sha !== current) return Response.json({}, { status: 409 });
    current = updated;
    return Response.json({
      content: { sha: updated },
      commit: { sha: updated },
    });
  }
  assert.equal(search, '?ref=main');
  return Response.json({
    type: 'file',
    encoding: 'base64',
    content: btoa('abc'),
    sha: original,
  });
}
runInNewContext(outputText, {
  exports: api,
  require: (key) => mocks[key],
  fetch: github,
  atob,
  btoa,
  TextDecoder,
  TextEncoder,
});
const read = () =>
  api.GET({
    nextUrl: new URL(
      'https://gestion-unificada.paddygestion.workers.dev/?ref=codex/prueba&path=test.ts',
    ),
  });
const save = (branch) =>
  api.POST({
    headers: new Headers({
      origin: 'https://gestion-unificada.paddygestion.workers.dev',
      'content-type': 'application/json',
    }),
    nextUrl: new URL('https://gestion-unificada.paddygestion.workers.dev'),
    json: () => ({
      action: 'save',
      branch,
      path: 'test.ts',
      sha: original,
      content: 'acción',
    }),
  });
assert.equal((await read()).status, 403);
assert.equal((await save('codex/prueba')).status, 403);
admin = true;
assert.equal((await save('main')).status, 400);
assert.equal(calls, 0);
assert.equal((await (await read()).json()).sha, original);
assert.equal((await (await save('codex/prueba')).json()).sha, updated);
assert.equal((await save('codex/prueba')).status, 409);
console.log(
  'TIC: permisos, rama nueva, UTF-8 y conflicto de versiones verificados.',
);

const releases = {};
const preview = 'https://abcd1234-gestion-unificada.paddygestion.workers.dev';
let passed = true;
let main = original;
let merges = 0;
let restored = false;
const branch = 'codex/prueba';
const worker = 'Workers Builds: gestion-unificada';
let reviewMode = 'existing';
let creations = 0;
function releaseFetch(url, options) {
  const { pathname } = new URL(url);
  const path = pathname.replace('/repos/DianaVeres/PaddyTools', '');
  const body = options.body ? JSON.parse(options.body) : {};
  if (path === '/pulls') {
    if (options.method === 'POST') {
      creations++;
      if (reviewMode === 'race') reviewMode = 'existing';
      return Response.json({ message: 'Validation Failed' }, { status: 422 });
    }
    return Response.json(reviewMode === 'existing' ? [{ number: 9 }] : []);
  }
  if (path === '/pulls/9')
    return Response.json({
      state: 'open',
      number: 9,
      draft: true,
      node_id: 'id',
      mergeable: true,
      changed_files: 1,
      base: { ref: 'main', sha: original },
      head: {
        ref: branch,
        sha: updated,
        repo: { full_name: 'DianaVeres/PaddyTools' },
      },
    });
  if (path.startsWith('/compare/'))
    return Response.json({
      behind_by: 0,
      files: [{ filename: 'app/test.ts', patch: '+ok' }],
    });
  if (path.endsWith('/check-runs'))
    return Response.json({
      check_runs: [
        ...['lint', 'pruebas'].map((name) => ({
          name,
          app: { slug: 'github-actions' },
          conclusion: passed ? 'success' : 'failure',
          html_url:
            'https://github.com/DianaVeres/PaddyTools/actions/runs/50/job/1',
        })),
        {
          app: { slug: 'cloudflare-workers-and-pages' },
          name: worker,
          conclusion: 'success',
          details_url: 'https://dash.cloudflare.com/production/previews/test',
        },
      ],
    });
  if (path.endsWith('/comments'))
    return Response.json([
      {
        user: { login: 'cloudflare-workers-and-pages[bot]' },
        body:
          '[cloudflare-bot-data]: #' +
          btoa(
            JSON.stringify({
              rows: [
                {
                  commit_hash: updated,
                  status: 'Deployed',
                  deployment_urls: [preview],
                },
              ],
            }),
          ),
      },
    ]);
  if (path.endsWith('/validate.yml/runs'))
    return Response.json({
      workflow_runs: [
        {
          head_branch: branch,
          id: 50,
          event: 'pull_request',
          conclusion: 'success',
        },
      ],
    });
  if (path === '/graphql')
    return Response.json({
      data: {
        markPullRequestReadyForReview: { pullRequest: { isDraft: false } },
      },
    });
  if (path === '/git/ref/heads/main')
    return Response.json({ object: { sha: main } });
  if (path === '/pulls/9/merge') {
    assert.equal(body.sha, updated);
    assert.equal(options.method, 'PUT');
    merges++;
    return Response.json({ merged: true, sha: updated });
  }
  if (path.startsWith('/commits/'))
    return Response.json({
      sha: path === '/commits/main' ? original : updated,
      parents: path === '/commits/main' ? [{ sha: updated }] : [],
      commit: {
        tree: { sha: 'tree' },
        author: { date: '2026-01-01' },
        message: 'test',
      },
    });
  if (path === '/git/commits') {
    assert.equal(body.tree, 'tree');
    assert.deepEqual(body.parents, [original]);
    return Response.json({ sha: 'new' });
  }
  if (path === '/git/refs') {
    assert.match(body.ref, /^refs\/heads\/codex\/restaurar-/);
    assert.equal(body.sha, 'new');
    restored = true;
    return Response.json({});
  }
  throw new Error('Ruta inesperada ' + path);
}
runInNewContext(outputText, {
  exports: releases,
  require: (key) => mocks[key],
  fetch: releaseFetch,
  atob,
  crypto,
});
const post = (
  body,
  origin = 'https://gestion-unificada.paddygestion.workers.dev',
) =>
  releases.POST({
    headers: new Headers({ origin, 'content-type': 'application/json' }),
    nextUrl: new URL('https://gestion-unificada.paddygestion.workers.dev'),
    json: () => body,
  });
const publish = {
  action: 'publish',
  branch,
  base: original,
  head: updated,
  preview,
  number: 9,
  confirmation: 'PUBLICAR bbbbbbb',
};
assert.equal((await post(publish, 'https://other.example')).status, 403);
for (const invalid of [
  { confirmation: '' },
  { head: original },
  { number: 10 },
  { preview: 'another' },
])
  assert.equal((await post({ ...publish, ...invalid })).status, 400);
passed = false;
assert.equal((await post(publish)).status, 400);
passed = true;
main = updated;
assert.equal((await post(publish)).status, 400);
main = original;
assert.equal(merges, 0);
assert.equal((await post(publish)).status, 200);
assert.equal(merges, 1);
assert.equal(
  (await post({ action: 'restore', base: original, target: 'unknown' })).status,
  400,
);
assert.equal(
  (await post({ action: 'restore', base: original, target: updated })).status,
  200,
);
assert.ok(restored);
assert.equal(merges, 1);
console.log(
  'Publicación confirmada, bloqueos y recuperación en rama verificados con GitHub simulado.',
);

const createReview = () => post({ action: 'pull-request', branch });
assert.equal((await (await createReview()).json()).existing, true);
assert.equal(creations, 0);
reviewMode = 'race';
assert.equal((await (await createReview()).json()).number, 9);
assert.equal(creations, 1);
reviewMode = 'invalid';
assert.equal((await createReview()).status, 400);
console.log(
  'Revisión existente, creación simultánea y rechazo real verificados.',
);

await import('./test-tic-agent.mjs');
