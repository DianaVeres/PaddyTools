/**
 * DOCUMENTACIÓN PADDYTOOLS
 * Ruta API responsable de administración TIC.
 * Consulta esta cabecera y los comentarios de las funciones exportadas antes de modificar el archivo.
 */
// MAPA TIC: todas las operaciones de repositorio (archivos, ramas, pruebas,
// revisiones, publicación e historial) pasan por esta API protegida.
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
  const response = await fetch(
    path === '/graphql' ? 'https://api.github.com/graphql' : `${API}${path}`,
    {
      cache: 'no-store',
      ...init,
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${secret}`,
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'PaddyTools-TIC',
      },
    },
  );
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

type Revision = {
  sha: string;
  commit: { message: string; tree: { sha: string }; author: { date: string } };
};
type Review = Pull & {
  node_id: string;
  state: string;
  draft: boolean;
  mergeable: boolean | null;
  changed_files: number;
  head: { sha: string; repo: { full_name: string } };
  base: { ref: string; sha: string };
};
type Check = {
  name: string;
  status: string;
  conclusion: string | null;
  app: { slug: string };
  html_url: string;
  details_url: string;
};
type Comment = { user: { login: string }; body: string };
type Preview = {
  commit_hash: string;
  status: string;
  deployment_urls?: string[];
};
type Change = {
  filename: string;
  previous_filename?: string;
  status: string;
  additions: number;
  deletions: number;
  patch?: string;
};
const hashPattern = /^[a-f0-9]{40}$/;
const worker = 'Workers Builds: gestion-unificada';
function buildStatus(checks: Check[], production: boolean) {
  return checks.find(
    (c) =>
      c.app.slug === 'cloudflare-workers-and-pages' &&
      c.name === worker &&
      c.details_url.includes(
        production ? '/production/builds/' : '/production/previews/',
      ),
  );
}
function previewUrl(comments: Comment[], sha: string) {
  for (const comment of comments) {
    if (comment.user.login !== 'cloudflare-workers-and-pages[bot]') continue;
    const encoded = comment.body.match(
      /\[cloudflare-bot-data\]: #([A-Za-z0-9+/=]+)/,
    )?.[1];
    if (!encoded) continue;
    try {
      const data = JSON.parse(atob(encoded)) as { rows: Preview[] };
      const url = data.rows.find(
        (row) => row.commit_hash === sha && row.status === 'Deployed',
      )?.deployment_urls?.[0];
      if (
        url &&
        /^https:\/\/[a-f0-9]{8}-gestion-unificada\.paddygestion\.workers\.dev\/?$/.test(
          url,
        )
      )
        return url;
    } catch {
      continue;
    }
  }
  return null;
}
async function checksFor(sha: string) {
  return (
    await github<{ check_runs: Check[] }>(
      `/commits/${sha}/check-runs?per_page=100`,
    )
  ).check_runs;
}
async function openReview(branch: string) {
  const list = await github<Pull[]>(
    `/pulls?state=open&base=main&head=${encodeURIComponent(OWNER + ':' + branch)}`,
  );
  return list.at(0);
}
async function reviewState(branch: string) {
  const open = await openReview(branch);
  if (!open)
    throw new Error(
      'Primero guarda los cambios y crea la revisión de esta rama.',
    );
  const pr = await github<Review>('/pulls/' + open.number);
  if (
    pr.state !== 'open' ||
    pr.head.ref !== branch ||
    pr.head.repo.full_name !== OWNER + '/' + REPO ||
    pr.base.ref !== 'main'
  )
    throw new Error('La revisión no pertenece a esta rama.');
  const head = pr.head.sha;
  const base = pr.base.sha;
  const [comparison, checks, comments, runs] = await Promise.all([
    github<{ behind_by: number; files: Change[] }>(
      `/compare/${base}...${head}`,
    ),
    checksFor(head),
    github<Comment[]>(`/issues/${pr.number}/comments?per_page=100`),
    github<{
      workflow_runs: {
        id: number;
        status: string;
        conclusion: string | null;
        head_branch: string;
        event: string;
      }[];
    }>(`/actions/workflows/validate.yml/runs?head_sha=${head}&per_page=100`),
  ]);
  const run = runs.workflow_runs.find(
    (r) =>
      r.head_branch === branch &&
      ['pull_request', 'workflow_dispatch'].includes(r.event),
  );
  const build = buildStatus(checks, false);
  const preview = previewUrl(comments, head);
  const tests = ['pruebas', 'lint'].map((name) =>
    checks.find(
      (c) =>
        c.app.slug === 'github-actions' &&
        c.name === name &&
        c.html_url.includes('/actions/runs/' + run?.id + '/'),
    ),
  );
  const files = comparison.files;
  const reason = comparison.behind_by
    ? 'La rama debe incorporar los últimos cambios de main.'
    : !pr.mergeable
      ? 'GitHub está comprobando la revisión o hay conflictos.'
      : !files.length || files.length !== pr.changed_files
        ? 'La comparación está vacía o incompleta.'
        : files.some(
              (f) =>
                f.filename.startsWith('.github/') ||
                f.previous_filename?.startsWith('.github/'),
            )
          ? 'Los cambios de automatización requieren revisión externa.'
          : run?.conclusion !== 'success' ||
              tests.some((c) => c?.conclusion !== 'success')
            ? 'Falta superar las pruebas y el análisis de código.'
            : build?.conclusion !== 'success' || !preview
              ? 'Falta la vista previa de Cloudflare para esta versión.'
              : '';
  return {
    number: pr.number,
    node: pr.node_id,
    draft: pr.draft,
    head,
    base,
    files,
    preview,
    reason,
    checks: [...tests, build].map((c, i) => ({
      name: ['Pruebas', 'Análisis', 'Cloudflare'][i],
      status: c?.conclusion || c?.status || 'pendiente',
    })),
  };
}
async function publish(branch: string, body: Record<string, unknown>) {
  const state = await reviewState(branch);
  if (state.reason) throw new Error(state.reason);
  if (
    body.head !== state.head ||
    body.base !== state.base ||
    body.number !== state.number ||
    body.preview !== state.preview ||
    body.confirmation !== 'PUBLICAR ' + state.head.slice(0, 7)
  )
    throw new Error('Revisa de nuevo la versión y confirma su publicación.');
  if (state.draft) {
    const response = await github<{
      data?: {
        markPullRequestReadyForReview?: { pullRequest: { isDraft: boolean } };
      };
    }>('/graphql', {
      method: 'POST',
      body: JSON.stringify({
        query:
          'mutation($id:ID!){markPullRequestReadyForReview(input:{pullRequestId:$id}){pullRequest{isDraft}}}',
        variables: { id: state.node },
      }),
    });
    if (
      response.data?.markPullRequestReadyForReview?.pullRequest.isDraft !==
      false
    )
      throw new Error('GitHub no permitió finalizar el borrador.');
  }
  const latest = await github<Ref>('/git/ref/heads/main');
  if (latest.object.sha !== state.base)
    throw new Error('main ha cambiado. Repite la revisión.');
  const merged = await github<{ merged: boolean; sha: string }>(
    `/pulls/${state.number}/merge`,
    {
      method: 'PUT',
      body: JSON.stringify({ sha: state.head, merge_method: 'merge' }),
    },
  );
  if (!merged.merged) throw new Error('GitHub no autorizó la fusión.');
  return { deployment: merged.sha };
}
async function history() {
  const versions: Revision[] = [];
  let ref = 'main';
  for (let i = 0; i < 6; i++) {
    const v: Revision & { parents: { sha: string }[] } = await github(
      '/commits/' + ref,
    );
    versions.push(v);
    if (!v.parents.length) break;
    ref = v.parents[0].sha;
  }
  return versions.map((v) => ({
    sha: v.sha,
    date: v.commit.author.date,
    title: v.commit.message.split('\n')[0],
  }));
}
async function restore(body: Record<string, unknown>) {
  const versions = await history();
  if (
    body.base !== versions[0].sha ||
    !versions.slice(1).some((v) => v.sha === body.target) ||
    typeof body.target !== 'string'
  )
    throw new Error('Actualiza el historial antes de recuperar una versión.');
  const target = await github<Revision>('/commits/' + body.target);
  const branch =
    'codex/restaurar-' +
    body.target.slice(0, 7) +
    '-' +
    crypto.randomUUID().slice(0, 8);
  const commit = await github<{ sha: string }>('/git/commits', {
    method: 'POST',
    body: JSON.stringify({
      message: 'TIC: recuperar código de ' + body.target,
      tree: target.commit.tree.sha,
      parents: [body.base],
    }),
  });
  await github('/git/refs', {
    method: 'POST',
    body: JSON.stringify({ ref: 'refs/heads/' + branch, sha: commit.sha }),
  });
  return { branch };
}

/** Consulta y devuelve datos de administración TIC tras validar la solicitud y los permisos. */
export async function GET(request: NextRequest) {
  if (!(await authorized(request)))
    return NextResponse.json({ error: 'Acceso restringido.' }, { status: 403 });
  try {
    const params = request.nextUrl.searchParams;
    if (params.get('view') === 'history')
      return NextResponse.json({ versions: await history() });
    if (params.get('view') === 'review')
      return NextResponse.json(
        await reviewState(safeBranch(params.get('ref'))),
      );
    if (params.get('view') === 'deployment') {
      const sha = params.get('sha') || '';
      if (!hashPattern.test(sha)) throw new Error('Versión no válida.');
      const build = buildStatus(await checksFor(sha), true);
      const main = await github<Ref>('/git/ref/heads/main');
      return NextResponse.json({
        status: build?.conclusion || build?.status || 'pendiente',
        current: main.object.sha === sha,
      });
    }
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

/** Crea o ejecuta datos de administración TIC tras validar la solicitud y los permisos. */
export async function POST(request: NextRequest) {
  if (!(await authorized(request)))
    return NextResponse.json({ error: 'Acceso restringido.' }, { status: 403 });
  try {
    if (
      request.headers.get('origin') !== request.nextUrl.origin ||
      request.headers.get('content-type')?.split(';')[0] !== 'application/json'
    )
      return NextResponse.json({ error: 'Origen no válido.' }, { status: 403 });
    const body = (await request.json()) as Record<string, unknown>;
    const action = body.action;
    if (action === 'restore') return NextResponse.json(await restore(body));
    const branch = safeBranch(body.branch);
    if (
      action === 'publish' &&
      request.nextUrl.origin !==
        'https://gestion-unificada.paddygestion.workers.dev'
    )
      throw new Error('Publica únicamente desde el panel TIC de producción.');
    if (action === 'publish')
      return NextResponse.json(await publish(branch, body));
    if (action === 'save') {
      if (
        typeof body.path !== 'string' ||
        typeof body.content !== 'string' ||
        typeof body.sha !== 'string' ||
        !/^[a-f0-9]{40}$/.test(body.sha)
      )
        throw new Error('Vuelve a abrir el archivo antes de guardar.');
      if (body.path.startsWith('.github/'))
        throw new Error('Las automatizaciones requieren revisión externa.');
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
      let result = await openReview(branch);
      let existing = Boolean(result);
      if (!result) {
        try {
          result = await github<Pull>('/pulls', {
            method: 'POST',
            body: JSON.stringify({
              title: `Cambios desde TIC: ${branch}`,
              head: branch,
              base: 'main',
              body: 'Cambios preparados desde el Centro de desarrollo de PaddyTools. Revisar pruebas antes de confirmar producción.',
              draft: true,
            }),
          });
        } catch (error) {
          if (!(error instanceof GithubError && error.status === 422))
            throw error;
          // Otro clic puede haber creado la revisión entre la consulta y el POST.
          result = await openReview(branch);
          if (!result)
            throw new Error(
              'GitHub rechazó la revisión. Comprueba que la rama tenga cambios guardados respecto a main.',
            );
          existing = true;
        }
      }
      return NextResponse.json({
        ok: true,
        existing,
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
