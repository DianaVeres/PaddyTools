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

class GithubError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

function filePath(path: string) {
  if (path.split('/').some((part) => !part || part === '.' || part === '..'))
    throw new Error('Ruta de archivo no válida.');
  return path.split('/').map(encodeURIComponent).join('/');
}

type Ref = { object: { sha: string } };
type FileInfo = {
  type: string;
  path: string;
  sha: string;
  content: string;
  encoding: string;
};
type Run = {
  id: number;
  name: string;
  head_branch: string;
  status: string;
  conclusion: string | null;
  html_url: string;
};
type Pull = {
  number: number;
  title: string;
  head: { ref: string };
  html_url: string;
};

async function github<T>(path: string, init?: RequestInit): Promise<T> {
  const secret = token();
  if (!secret) throw new Error('GITHUB_TOKEN no está configurado.');
  const response = await fetch(`${API}${path}`, {
    ...init,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${secret}`,
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'PaddyTools-TIC',
    },
  });
  const data = (await response.json().catch(() => ({}))) as T & {
    message?: string;
  };
  if (!response.ok)
    throw new GithubError(
      response.status,
      typeof data?.message === 'string'
        ? data.message
        : `GitHub ${response.status}`,
    );
  return data;
}

function safeBranch(value: unknown) {
  const branch = typeof value === 'string' ? value.trim() : '';
  if (
    branch.includes('..') ||
    branch.includes('//') ||
    branch.endsWith('/') ||
    !/^codex\/[a-z0-9][a-z0-9._/-]{2,80}$/i.test(branch)
  )
    throw new Error(
      'La rama debe comenzar por codex/ y tener un nombre válido.',
    );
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
    let ref = request.nextUrl.searchParams.get('ref') || 'main';
    if (ref !== 'main') {
      ref = safeBranch(ref);
      try {
        await github('/git/ref/heads/' + encodeURIComponent(ref));
      } catch (error) {
        if (!(error instanceof GithubError && error.status === 404))
          throw error;
        ref = 'main';
      }
    }
    const path = request.nextUrl.searchParams.get('path');
    if (path) {
      const file = await github<FileInfo>(
        `/contents/${filePath(path)}?ref=${encodeURIComponent(ref)}`,
      );
      if (file.type !== 'file' || file.encoding !== 'base64')
        throw new Error('Selecciona un archivo.');
      return NextResponse.json({
        path: file.path,
        sha: file.sha,
        content: new TextDecoder('utf-8', { fatal: true }).decode(
          Uint8Array.from(atob(file.content), (c) => c.charCodeAt(0)),
        ),
      });
    }
    const [repo, branches, pulls, runs] = await Promise.all([
      github<{ full_name: string; default_branch: string }>(''),
      github<{ name: string }[]>('/branches?per_page=50'),
      github<Pull[]>('/pulls?state=open&per_page=20'),
      github<{ workflow_runs: Run[] }>('/actions/runs?per_page=10'),
    ]);
    const tree = await github<{ tree: { type: string; path: string }[] }>(
      `/git/trees/${encodeURIComponent(ref)}?recursive=1`,
    );
    return NextResponse.json({
      repository: repo.full_name,
      defaultBranch: repo.default_branch,
      branches: branches.map((item) => item.name),
      files: tree.tree
        .filter((item) => item.type === 'blob')
        .map((item) => item.path),
      pulls: pulls.map((item) => ({
        number: item.number,
        title: item.title,
        branch: item.head.ref,
        url: item.html_url,
      })),
      runs: runs.workflow_runs.map((item) => ({
        id: item.id,
        name: item.name,
        branch: item.head_branch,
        status: item.status,
        conclusion: item.conclusion,
        url: item.html_url,
      })),
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Error de GitHub.' },
      { status: 400 },
    );
  }
}

export async function POST(request: NextRequest) {
  if (!(await authorized(request)))
    return NextResponse.json({ error: 'Acceso restringido.' }, { status: 403 });
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const action = body.action;
    const branch = safeBranch(body.branch);
    if (action === 'save') {
      if (
        typeof body.path !== 'string' ||
        typeof body.content !== 'string' ||
        typeof body.sha !== 'string' ||
        !/^[a-f0-9]{40}$/.test(body.sha)
      )
        throw new Error('Vuelve a abrir el archivo antes de guardar.');
      const path = filePath(body.path);
      try {
        await github('/git/ref/heads/' + encodeURIComponent(branch));
      } catch (error) {
        if (!(error instanceof GithubError && error.status === 404))
          throw error;
        const main = await github<Ref>('/git/ref/heads/main');
        await github('/git/refs', {
          method: 'POST',
          body: JSON.stringify({
            ref: `refs/heads/${branch}`,
            sha: main.object.sha,
          }),
        });
      }
      const encoded = btoa(
        Array.from(new TextEncoder().encode(body.content), (byte) =>
          String.fromCharCode(byte),
        ).join(''),
      );
      const result = await github<{
        commit: { sha: string };
        content: { sha: string };
      }>(`/contents/${path}`, {
        method: 'PUT',
        body: JSON.stringify({
          message: `TIC: actualizar ${body.path}`,
          content: encoded,
          branch,
          sha: body.sha,
        }),
      });
      return NextResponse.json({
        ok: true,
        commit: result.commit.sha,
        sha: result.content.sha,
      });
    }
    if (action === 'pull-request') {
      const result = await github<Pull>('/pulls', {
        method: 'POST',
        body: JSON.stringify({
          title: `Cambios desde TIC: ${branch}`,
          head: branch,
          base: 'main',
          body: 'Cambios preparados desde el Centro de desarrollo de PaddyTools. Revisar pruebas antes de confirmar producción.',
          draft: true,
        }),
      });
      return NextResponse.json({
        ok: true,
        url: result.html_url,
        number: result.number,
      });
    }
    if (action === 'run-tests') {
      await github('/actions/workflows/validate.yml/dispatches', {
        method: 'POST',
        body: JSON.stringify({ ref: branch }),
      });
      return NextResponse.json({ ok: true });
    }
    throw new Error('Acción no permitida.');
  } catch (error) {
    if (error instanceof GithubError && error.status === 409)
      return NextResponse.json(
        {
          error:
            'Conflicto de versiones. Conserva tus cambios y vuelve a abrir el archivo.',
        },
        { status: 409 },
      );
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : 'No se pudo completar la acción.',
      },
      { status: 400 },
    );
  }
}
