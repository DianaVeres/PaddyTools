const repositoryApi = 'https://api.github.com/repos/DianaVeres/PaddyTools';
const sourcePath =
  /^(?:(?:app|components|lib|scripts|hooks|styles|migrations|workers|docs|drizzle|tests)\/(?:[\w@()[\].-]+\/)*)?[\w@()[\].-]+\.(?:[cm]?[jt]sx?|css|scss|md|sql|ya?ml|json)$/i;
const unavailablePath =
  /(?:^|\/)(?:\.|(?:secrets?|credentials?|private[-_]keys?)(?:[./_-]|$)|(?:node_modules|deployed|fixtures|backups)(?:\/|$))/i;

export type AgentFile = { path: string; sha: string; content: string };
export type AgentEdit = { path: string; before: string; after: string };
export type AgentProposal = AgentFile & { edits: Omit<AgentEdit, 'path'>[] };

export function isAgentSource(path: string) {
  return (
    path.length <= 300 && sourcePath.test(path) && !unavailablePath.test(path)
  );
}

export function agentBranch(value: unknown) {
  const branch = typeof value === 'string' ? value.trim() : '';
  if (
    !/^codex\/[a-z0-9][a-z0-9._/-]{2,80}$/i.test(branch) ||
    branch.includes('..') ||
    branch.includes('//') ||
    branch.endsWith('/')
  )
    throw new Error('Selecciona una rama válida que empiece por codex/.');
  return branch;
}

class RepositoryError extends Error {
  constructor(public status: number) {
    super(`GitHub respondió con estado ${status}.`);
  }
}

export function agentRepository(token: string, branch: string) {
  async function get<T>(path: string) {
    const response = await fetch(repositoryApi + path, {
      method: 'GET',
      cache: 'no-store',
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: 'Bearer ' + token,
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'PaddyTools-TIC',
      },
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new RepositoryError(response.status);
    return (await response.json()) as T;
  }

  type Ref = { object: { sha: string } };
  let snapshot: Promise<string> | undefined;
  function revision() {
    snapshot ??= get<Ref>('/git/ref/heads/' + encodeURIComponent(branch))
      .catch((error: unknown) => {
        if (error instanceof RepositoryError && error.status === 404)
          return get<Ref>('/git/ref/heads/main');
        throw error;
      })
      .then(({ object }) => {
        if (!/^[a-f0-9]{40}$/.test(object?.sha))
          throw new Error('GitHub no devolvió una revisión válida.');
        return object.sha;
      });
    return snapshot;
  }

  let tree: Promise<string[]> | undefined;
  async function search(query: string) {
    const tokens =
      query
        .normalize('NFD')
        .replace(/\p{M}/gu, '')
        .toLowerCase()
        .match(/[a-z0-9]+/g)
        ?.slice(0, 10) ?? [];
    if (!tokens.length)
      throw new Error('Indica un nombre o términos de búsqueda.');
    type Tree = { truncated: boolean; tree: { type: string; path: string }[] };
    tree ??= revision().then((sha) =>
      get<Tree>(`/git/trees/${sha}?recursive=1`).then((result) => {
        if (result.truncated)
          throw new Error('GitHub devolvió un índice incompleto.');
        return result.tree
          .filter((entry) => entry.type === 'blob' && isAgentSource(entry.path))
          .map((entry) => entry.path);
      }),
    );
    return (await tree)
      .map((path) => {
        const name = path.toLowerCase();
        const count = tokens.filter((term) => name.includes(term)).length;
        return { path, count, exact: name.includes(query.toLowerCase()) };
      })
      .filter(({ count }) => count)
      .sort(
        (a, b) =>
          Number(b.exact) - Number(a.exact) ||
          b.count - a.count ||
          a.path.length - b.path.length ||
          a.path.localeCompare(b.path),
      )
      .slice(0, 25)
      .map(({ path }) => path);
  }

  async function read(path: string): Promise<AgentFile> {
    if (!isAgentSource(path))
      throw new Error('Esta ruta no está disponible para el agente.');
    const encoded = path.split('/').map(encodeURIComponent).join('/');
    const sha = await revision();
    const file = await get<{
      type: string;
      encoding: string;
      sha: string;
      size: number;
      content: string;
    }>(`/contents/${encoded}?ref=${sha}`);
    if (
      file.type !== 'file' ||
      file.encoding !== 'base64' ||
      !/^[a-f0-9]{40}$/.test(file.sha) ||
      file.size > 200_000
    )
      throw new Error('Selecciona un archivo de texto de hasta 200 KB.');
    const content = new TextDecoder('utf-8', { fatal: true }).decode(
      Uint8Array.from(atob(file.content), (char) => char.charCodeAt(0)),
    );
    if (content.includes('\0')) throw new Error('El archivo no es texto.');
    return { path, sha: file.sha, content };
  }

  return { search, read };
}

/** Aplica ediciones solo cuando el texto citado se leyó y encaja en un único punto. */
export function buildAgentProposals(
  edits: AgentEdit[],
  files: ReadonlyMap<string, AgentFile>,
  excerpts: ReadonlyMap<string, string[]>,
) {
  const byPath = new Map<string, AgentEdit[]>();
  const proposals: AgentProposal[] = [];
  const rejected: string[] = [];
  for (const edit of edits) {
    const previous = byPath.get(edit.path) || [];
    previous.push(edit);
    byPath.set(edit.path, previous);
  }
  for (const [path, changes] of byPath) {
    const file = files.get(path);
    const visible = excerpts.get(path) || [];
    if (!file || !visible.length) {
      rejected.push(path);
      continue;
    }
    const ranges = changes
      .map(({ before, after }) => {
        const start = file.content.indexOf(before);
        const valid =
          before.trim() &&
          before !== after &&
          start >= 0 &&
          file.content.indexOf(before, start + 1) === -1 &&
          visible.some((excerpt) => excerpt.includes(before));
        return { before, after, start, end: start + before.length, valid };
      })
      .sort((a, b) => a.start - b.start);
    if (
      ranges.some(
        (range, index) =>
          !range.valid || (index > 0 && ranges[index - 1].end > range.start),
      )
    ) {
      rejected.push(path);
      continue;
    }
    let content = file.content;
    for (const { start, end, after } of ranges.toReversed())
      content = content.slice(0, start) + after + content.slice(end);
    proposals.push({
      ...file,
      content,
      edits: ranges.map(({ before, after }) => ({ before, after })),
    });
  }
  return { proposals, rejected };
}
