'use client';

/**
 * DOCUMENTACIÓN PADDYTOOLS
 * Módulo de interfaz responsable de administración TIC.
 * Consulta esta cabecera y los comentarios de las funciones exportadas antes de modificar el archivo.
 */

// MAPA: esta es la pantalla principal de TIC → Desarrollo. Consulta README.md
// en esta misma carpeta antes de buscar el agente, GitHub o publicaciones.

import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Code2,
  GitBranch,
  Play,
  RefreshCw,
  Save,
  Send,
} from 'lucide-react';
import Link from 'next/link';
import '../tic.css';
import type { AgentProposal } from '@/lib/tic-agent-repository';
import { AiAgent } from './ai-agent';
import { Releases } from './releases';

type Hub = {
  repository: string;
  branches: string[];
  files: string[];
  pulls: { number: number; title: string; branch: string; url: string }[];
  runs: {
    id: number;
    name: string;
    branch: string;
    status: string;
    conclusion: string | null;
    url: string;
  }[];
};

/** Renderiza la pantalla principal de administración TIC y coordina sus interacciones. */
export default function DevelopmentPage() {
  const [hub, setHub] = useState<Hub | null>(null);
  const [branch, setBranch] = useState('codex/cambio-tic');
  const [saved, setSaved] = useState('');
  const [revision, setRevision] = useState(0);
  const [sha, setSha] = useState('');
  const [path, setPath] = useState('');
  const [content, setContent] = useState('');
  const [filter, setFilter] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const dirty = content !== saved;
  const files = useMemo(
    () =>
      (hub?.files || [])
        .filter((item) => item.toLowerCase().includes(filter.toLowerCase()))
        .slice(0, 400),
    [hub, filter],
  );

  async function load(ref: string, signal?: AbortSignal) {
    try {
      const res = await fetch(
        `/api/tic/github?ref=${encodeURIComponent(ref || 'main')}`,
        { signal, cache: 'no-store' },
      );
      const data = (await res.json()) as Hub & { error?: string };
      if (!res.ok)
        throw new Error(data.error || 'No se pudo conectar con GitHub.');
      if (!signal?.aborted) setHub(data);
    } catch (error) {
      if (!signal?.aborted)
        setMessage(
          error instanceof Error ? error.message : 'Error de conexión.',
        );
    }
  }
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => void load('main', controller.signal), 0);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, []);
  async function openFile(file: string, proposal?: AgentProposal) {
    if (busy || (proposal && dirty)) return false;
    if (dirty && !window.confirm('¿Descartar los cambios sin guardar?')) return false;
    setBusy(true);
    setMessage('');
    try {
      const res = await fetch(
        `/api/tic/github?ref=${encodeURIComponent(branch)}&path=${encodeURIComponent(file)}`,
        { cache: 'no-store' },
      );
      const data = (await res.json()) as {
        content?: string;
        sha?: string;
        error?: string;
      };
      if (!res.ok || !data.sha || typeof data.content !== 'string')
        throw new Error(data.error || 'No se pudo abrir el archivo.');
      if (proposal && proposal.sha !== data.sha)
        throw new Error('El archivo cambió en GitHub. Pide al agente una propuesta actualizada.');
      setSaved(data.content);
      setContent(proposal ? proposal.content : data.content);
      setPath(file);
      setSha(data.sha);
      if (proposal)
        setMessage('Propuesta abierta en el editor. Revísala y guarda el archivo en la rama.');
      return true;
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Error de conexión.');
      return false;
    } finally {
      setBusy(false);
    }
  }
  async function act(action: string) {
    setBusy(true);
    setMessage('');
    try {
      const res = await fetch('/api/tic/github', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          action === 'save'
            ? { action, branch, path, content, sha }
            : { action, branch },
        ),
      });
      const data = (await res.json()) as {
        number?: number;
        existing?: boolean;
        error?: string;
        sha?: string;
      };
      if (!res.ok)
        throw new Error(data.error || 'No se pudo completar la acción.');
      if (data.sha) {
        setSha(data.sha);
        setSaved(content);
      }
      setRevision((n) => n + 1);
      setMessage(
        action === 'save'
          ? 'Archivo guardado en la rama segura.'
          : action === 'run-tests'
            ? 'Pruebas iniciadas.'
            : `La revisión #${data.number} ${data.existing ? 'ya está abierta' : 'se ha creado'}. Pulsa «Revisar cambios» para ver los resultados.`,
      );
      await load(branch);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Error de conexión.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="dev-page">
      <header className="dev-header">
        <div>
          <Link href="/tic">
            <ArrowLeft /> TIC
          </Link>
          <p>DESARROLLO SEGURO</p>
          <h1>
            <Code2 /> Centro de desarrollo
          </h1>
          <span>Rama → pruebas → revisión → confirmación de producción</span>
        </div>
        <button onClick={() => void load(branch)} disabled={busy}>
          <RefreshCw className={busy ? 'spin' : ''} /> Actualizar
        </button>
      </header>
      {message && <div className="dev-message">{message}</div>}
      <section className="dev-flow">
        <div className="active">
          <GitBranch />
          1. Rama segura
        </div>
        <div>
          <Play />
          2. Pruebas
        </div>
        <div>
          <CheckCircle2 />
          3. Revisión
        </div>
        <div>
          <Send />
          4. Producción
        </div>
      </section>
      <section className="dev-toolbar">
        <label>
          Rama
          <input
            disabled={busy || dirty}
            list="branch-list"
            value={branch}
            onChange={(e) => {
              setBranch(e.target.value);
              setMessage('');
              setSha('');
              setPath('');
              setContent('');
              setSaved('');
            }}
            placeholder="codex/mi-cambio"
          />
        </label>
        <button
          disabled={busy || dirty}
          onClick={() => {
            setBranch('codex/tic-' + crypto.randomUUID().slice(0, 8));
            setContent('');
            setSaved('');
            setPath('');
            setSha('');
            setMessage(
              'Nueva rama desde main. Se creará al guardar el primer archivo.',
            );
            void load('main');
          }}
        >
          Nueva rama
        </button>
        <datalist id="branch-list">
          {hub?.branches
            .filter((b) => b.startsWith('codex/'))
            .map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
        </datalist>
        <button onClick={() => act('run-tests')} disabled={busy || dirty}>
          <Play /> Ejecutar pruebas
        </button>
        <button onClick={() => act('pull-request')} disabled={busy || dirty}>
          <Send /> Crear revisión
        </button>
      </section>
      {dirty && (
        <div className="dev-message">
          Cambios sin guardar.{' '}
          <button disabled={busy} onClick={() => setContent(saved)}>
            Descartar edición
          </button>
        </div>
      )}
      <Releases
        key={branch + ':' + revision}
        branch={branch}
        disabled={busy || dirty}
        lock={(busyNow) => {
          if (busyNow) setMessage('');
          setBusy(busyNow);
        }}
        select={(next) => {
          setBranch(next);
          setContent('');
          setSaved('');
          setPath('');
          setSha('');
          setMessage(
            'Rama de recuperación preparada. Pulsa Crear revisión y revisa las diferencias.',
          );
          void load(next);
        }}
      />
      <AiAgent
        key={branch}
        branch={branch}
        path={path}
        disabled={busy}
        canApply={!dirty}
        apply={(proposal) => openFile(proposal.path, proposal)}
      />
      <section className="dev-workspace">
        <aside>
          <h2>{hub?.repository || 'Repositorio'}</h2>
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Buscar archivo…"
          />
          {files.map((file) => (
            <button
              className={file === path ? 'active' : ''}
              key={file}
              disabled={busy}
              onClick={() => openFile(file)}
            >
              {file}
            </button>
          ))}
        </aside>
        <article>
          <div className="dev-editor-head">
            <div>
              <b>{path || 'Selecciona un archivo'}</b>
              <small>Los cambios nunca se escriben directamente en main.</small>
            </div>
            <button
              onClick={() => act('save')}
              disabled={busy || !dirty || !path || !sha}
            >
              <Save /> Guardar en rama
            </button>
          </div>
          <textarea
            readOnly={busy || !sha}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            spellCheck={false}
            placeholder="Selecciona un archivo del repositorio…"
          />
        </article>
      </section>
      <section className="dev-status">
        <div>
          <h2>Pruebas recientes</h2>
          {hub?.runs.map((run) => (
            <a href={run.url} target="_blank" key={run.id}>
              {run.name} · {run.branch} · {run.conclusion || run.status}
            </a>
          ))}
        </div>
        <div>
          <h2>Revisiones abiertas</h2>
          {hub?.pulls.map((pr) => (
            <a href={pr.url} target="_blank" key={pr.number}>
              #{pr.number} {pr.title} · {pr.branch}
            </a>
          ))}
        </div>
      </section>
    </main>
  );
}
