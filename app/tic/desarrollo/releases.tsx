'use client';

/**
 * DOCUMENTACIÓN PADDYTOOLS
 * Módulo de interfaz responsable de administración TIC.
 * Consulta esta cabecera y los comentarios de las funciones exportadas antes de modificar el archivo.
 */

// MAPA TIC: revisión de diferencias, controles de pruebas, publicación e historial.
// No debilites las confirmaciones ni las comprobaciones previas a producción.
import { useEffect, useState } from 'react';
import { History, GitCompare, ExternalLink, CloudUpload } from 'lucide-react';

type Review = {
  number: number;
  head: string;
  base: string;
  preview: string | null;
  reason: string;
  checks: { name: string; status: string }[];
  files: {
    filename: string;
    previous_filename?: string;
    status: string;
    additions: number;
    deletions: number;
    patch?: string;
  }[];
};
type Version = { sha: string; date: string; title: string };
const labels: Record<string, string> = {
  success: 'Correcto',
  failure: 'Falló',
  in_progress: 'En curso',
  queued: 'En cola',
  cancelled: 'Cancelado',
  pending: 'Pendiente',
};
async function api<T>(query: string, payload?: object) {
  const response = await fetch('/api/tic/github' + query, {
    cache: 'no-store',
    ...(payload
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        }
      : {}),
  });
  const data = (await response.json()) as T & { error?: string };
  if (!response.ok)
    throw new Error(data.error || 'No se pudo consultar GitHub.');
  return data;
}
function Deployment({ sha }: { sha: string }) {
  const [status, setStatus] = useState('Esperando a Cloudflare…');
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    async function refresh(count: number) {
      try {
        const result = await api<{ status: string; current: boolean }>(
          '?view=deployment&sha=' + sha,
        );
        if (stopped) return;
        if (!result.current) {
          setStatus('main ya contiene otra versión. Consulta el historial.');
          return;
        }
        if (result.status === 'success') {
          setStatus('Cloudflare ha publicado la versión en producción.');
          return;
        }
        if (
          !['pendiente', 'queued', 'pending', 'in_progress'].includes(
            result.status,
          )
        ) {
          setStatus(
            'Producción sin confirmar. Cloudflare · ' +
              (labels[result.status] || result.status),
          );
          return;
        }
        setStatus(
          count < 30
            ? 'Esperando a Cloudflare…'
            : 'El despliegue sigue pendiente. Actualiza el estado.',
        );
        if (count < 30)
          timer = setTimeout(() => void refresh(count + 1), 10000);
      } catch {
        if (!stopped) setStatus('No se pudo comprobar el despliegue.');
      }
    }
    void refresh(0);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [sha, attempt]);
  return (
    <output>
      Versión {sha.slice(0, 7)} en main · {status}{' '}
      <button onClick={() => retry(attempt + 1)}>Actualizar estado</button>
    </output>
  );
}

/** Expone Releases para reutilizar esta responsabilidad de administración TIC en otros módulos. */
export function Releases({
  branch,
  disabled,
  select,
  lock,
}: {
  branch: string;
  disabled: boolean;
  select: (branch: string) => void;
  lock: (value: boolean) => void;
}) {
  const [review, setReview] = useState<Review>();
  const [versions, setVersions] = useState<Version[]>([]);
  const [notice, setNotice] = useState('');
  const [confirmed, confirm] = useState('');
  const [visited, visit] = useState(false);
  const [deployment, deploy] = useState('');
  async function work(task: () => Promise<void>) {
    lock(true);
    setNotice('');
    try {
      await task();
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'Error de conexión.');
    } finally {
      lock(false);
    }
  }
  function compare() {
    setReview(undefined);
    visit(false);
    confirm('');
    setVersions([]);
    void work(async () =>
      setReview(
        await api<Review>('?view=review&ref=' + encodeURIComponent(branch)),
      ),
    );
  }
  function history() {
    setReview(undefined);
    void work(async () =>
      setVersions(
        (await api<{ versions: Version[] }>('?view=history')).versions,
      ),
    );
  }
  function restore(v: Version) {
    if (
      !window.confirm(
        '¿Preparar una rama con todo el código de ' +
          v.sha.slice(0, 7) +
          '? Se conservarán los datos y producción seguirá igual.',
      )
    )
      return;
    void work(async () => {
      const result = await api<{ branch: string }>('', {
        action: 'restore',
        target: v.sha,
        base: versions[0].sha,
      });
      select(result.branch);
    });
  }
  function publish(r: Review) {
    void work(async () => {
      const result = await api<{ deployment: string }>('', {
        action: 'publish',
        branch,
        number: r.number,
        head: r.head,
        base: r.base,
        preview: r.preview,
        confirmation: confirmed,
      });
      setReview(undefined);
      deploy(result.deployment);
    });
  }
  const phrase = 'PUBLICAR ' + review?.head.slice(0, 7);
  return (
    <section className="releases" aria-label="Publicaciones">
      <div className="release-actions">
        <button disabled={disabled} onClick={compare}>
          <GitCompare /> Revisar cambios
        </button>
        <button disabled={disabled} onClick={history}>
          <History /> Historial y recuperación
        </button>
        {!review && !deployment && !versions.length && (
          <small>Si ya hay una revisión, pulsa «Revisar cambios».</small>
        )}
      </div>
      {notice && <p role="alert">{notice}</p>}
      {deployment && <Deployment sha={deployment} />}
      {versions.length > 0 && (
        <>
          <h2>Versiones recientes de main</h2>
          <p>
            Recuperar crea una rama con el código completo de esa versión. No
            revierte datos, migraciones ni secretos.
          </p>
          {versions.map((v, i) => (
            <div className="version" key={v.sha}>
              <code>{v.sha.slice(0, 7)}</code>
              <span>
                {v.title}
                <small>{new Date(v.date).toLocaleString('es-ES')}</small>
              </span>
              {i === 0 ? (
                <b>Actual en main</b>
              ) : (
                <button disabled={disabled} onClick={() => restore(v)}>
                  Preparar recuperación
                </button>
              )}
            </div>
          ))}
        </>
      )}
      {review && (
        <>
          <h2>
            Revisión #{review.number} · {review.base.slice(0, 7)} →{' '}
            {review.head.slice(0, 7)}
          </h2>
          <div className="release-actions">
            {review.checks.map((c) => (
              <span
                key={c.name}
                className={c.status === 'success' ? 'passed' : ''}
              >
                {c.name} · {labels[c.status] || c.status}
              </span>
            ))}
            <button disabled={disabled} onClick={compare}>
              Actualizar revisión
            </button>
          </div>
          {review.files.map((f) => (
            <details key={f.filename}>
              <summary>
                {f.previous_filename && f.previous_filename + ' → '}
                {f.filename} · {f.status} <b>+{f.additions}</b>{' '}
                <em>−{f.deletions}</em>
              </summary>
              <pre>
                {f.patch
                  ? f.patch.split('\n').map((line, i) => (
                      <span
                        key={i}
                        className={
                          line.startsWith('+')
                            ? 'plus'
                            : line.startsWith('-')
                              ? 'minus'
                              : ''
                        }
                      >
                        {line + '\n'}
                      </span>
                    ))
                  : 'GitHub no proporciona diferencias de texto para este archivo.'}
              </pre>
            </details>
          ))}
          {review.preview && (
            <>
              <p>
                La vista previa puede usar datos reales. Evita modificar
                registros.
              </p>
              <a
                href={review.preview}
                rel="noopener noreferrer"
                target="_blank"
                onClick={() => visit(true)}
              >
                Abrir vista previa <ExternalLink size={15} />
              </a>
            </>
          )}
          {review.reason ? (
            <output>{review.reason}</output>
          ) : (
            <>
              <p>
                Al confirmar, GitHub fusionará esta revisión en main y
                Cloudflare iniciará la publicación en producción.
              </p>
              <div className="release-actions">
                <label>
                  Tras comprobar la vista previa escribe{' '}
                  <strong>{phrase}</strong>{' '}
                  <input
                    value={confirmed}
                    disabled={!visited || disabled}
                    onChange={(e) => confirm(e.target.value)}
                  />
                </label>
                <button
                  className="publish"
                  disabled={disabled || !visited || confirmed !== phrase}
                  onClick={() => publish(review)}
                >
                  <CloudUpload /> Publicar en producción
                </button>
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}
