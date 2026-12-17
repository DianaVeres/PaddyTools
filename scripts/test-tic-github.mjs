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
    nextUrl: new URL('https://example.com/?ref=codex/prueba&path=test.ts'),
  });
const save = (branch) =>
  api.POST({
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
