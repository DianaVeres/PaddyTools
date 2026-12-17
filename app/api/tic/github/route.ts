import { NextRequest, NextResponse } from 'next/server';
import { env } from 'cloudflare:workers';
import { getSessionUser } from '@/lib/auth';
import { isPermissionsAdmin } from '@/lib/module-permissions';

const OWNER = 'DianaVeres';
const REPO = 'PaddyTools';
const API = `https://api.github.com/repos/${OWNER}/${REPO}`;

function token() {
  return (env as unknown as { GITHUB_TOKEN?: string }).GITHUB_TOKEN;
}

async function github(path: string, init?: RequestInit): Promise<any> {
  const secret = token();
  if (!secret) throw new Error('GITHUB_TOKEN no está configurado.');
  const response = await fetch(`${API}${path}`, {
    ...init,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${secret}`,
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'PaddyTools-TIC',
      ...(init?.headers || {}),
    },
  });
  const data = (await response.json().catch(() => ({}))) as any;
  if (!response.ok)
    throw new Error(
      typeof data?.message === 'string' ? data.message : `GitHub ${response.status}`,
    );
  return data;
}

function safeBranch(value: unknown) {
  const branch = typeof value === 'string' ? value.trim() : '';
  if (!/^codex\/[a-z0-9][a-z0-9._/-]{2,80}$/i.test(branch))
    throw new Error('La rama debe comenzar por codex/ y tener un nombre válido.');
  return branch;
}

async function authorized(request: NextRequest) {
  const user = await getSessionUser(request);
  return isPermissionsAdmin(user?.email);
}

export async function GET(request: NextRequest) {
  if (!(await authorized(request)))
    return NextResponse.json({ error: 'Acceso restringido.' }, { status: 403 });
  try {
    const ref = request.nextUrl.searchParams.get('ref') || 'main';
    const path = request.nextUrl.searchParams.get('path');
    if (path) {
      const file = await github(`/contents/${path.split('/').map(encodeURIComponent).join('/')}?ref=${encodeURIComponent(ref)}`);
      if (file.type !== 'file') throw new Error('Selecciona un archivo.');
      return NextResponse.json({
        path: file.path,
        sha: file.sha,
        content: decodeURIComponent(escape(atob(String(file.content).replace(/\n/g, '')))),
      });
    }
    const [repo, branches, pulls, runs] = await Promise.all([
      github(''),
      github('/branches?per_page=50'),
      github('/pulls?state=open&per_page=20'),
      github('/actions/runs?per_page=10'),
    ]);
    const tree = await github(`/git/trees/${encodeURIComponent(ref)}?recursive=1`);
    return NextResponse.json({
      repository: repo.full_name,
      defaultBranch: repo.default_branch,
      branches: branches.map((item: any) => item.name),
      files: tree.tree.filter((item: any) => item.type === 'blob').map((item: any) => item.path),
      pulls: pulls.map((item: any) => ({ number: item.number, title: item.title, branch: item.head.ref, url: item.html_url })),
      runs: runs.workflow_runs.map((item: any) => ({ id: item.id, name: item.name, branch: item.head_branch, status: item.status, conclusion: item.conclusion, url: item.html_url })),
    });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Error de GitHub.' }, { status: 400 });
  }
}

export async function POST(request: NextRequest) {
  if (!(await authorized(request)))
    return NextResponse.json({ error: 'Acceso restringido.' }, { status: 403 });
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const action = String(body.action || '');
    const branch = safeBranch(body.branch);
    if (action === 'save') {
      const path = String(body.path || '').replace(/^\/+/, '');
      if (!path || path.includes('..')) throw new Error('Ruta de archivo no válida.');
      const main = await github('/git/ref/heads/main');
      try {
        await github(`/git/ref/heads/${branch.replaceAll('/', '%2F')}`);
      } catch {
        await github('/git/refs', { method: 'POST', body: JSON.stringify({ ref: `refs/heads/${branch}`, sha: main.object.sha }) });
      }
      let existing: any = null;
      try {
        existing = await github(`/contents/${path.split('/').map(encodeURIComponent).join('/')}?ref=${encodeURIComponent(branch)}`);
      } catch {}
      const encoded = btoa(unescape(encodeURIComponent(String(body.content ?? ''))));
      const result = await github(`/contents/${path.split('/').map(encodeURIComponent).join('/')}`, {
        method: 'PUT',
        body: JSON.stringify({ message: String(body.message || `TIC: actualizar ${path}`), content: encoded, branch, ...(existing?.sha ? { sha: existing.sha } : {}) }),
      });
      return NextResponse.json({ ok: true, commit: result.commit?.sha });
    }
    if (action === 'pull-request') {
      const result = await github('/pulls', {
        method: 'POST',
        body: JSON.stringify({ title: String(body.title || `Cambios desde TIC: ${branch}`), head: branch, base: 'main', body: String(body.description || 'Cambios preparados desde el Centro de desarrollo de PaddyTools. Revisar pruebas antes de confirmar producción.'), draft: true }),
      });
      return NextResponse.json({ ok: true, url: result.html_url, number: result.number });
    }
    if (action === 'run-tests') {
      await github('/actions/workflows/validate.yml/dispatches', { method: 'POST', body: JSON.stringify({ ref: branch }) });
      return NextResponse.json({ ok: true });
    }
    throw new Error('Acción no permitida.');
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'No se pudo completar la acción.' }, { status: 400 });
  }
}
