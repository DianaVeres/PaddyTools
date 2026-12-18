'use client';

/**
 * DOCUMENTACIÓN PADDYTOOLS
 * Módulo de interfaz responsable de administración TIC.
 * Consulta esta cabecera y los comentarios de las funciones exportadas antes de modificar el archivo.
 */

// MAPA TIC: pantalla para explorar bases y ejecutar consultas controladas.
// Su backend está en app/api/tic/database/route.ts.

import Link from 'next/link';

import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Braces,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  Database,
  X,
  Play,
  Table2,
} from 'lucide-react';
import '../tic.css';

function cellText(value: unknown) {
  if (value == null) return '';
  return typeof value === 'string' ? value : JSON.stringify(value);
}

type TableInfo = { name: string; label: string; count: number };
type Column = { name: string; type: string; notnull: number; pk: number };
type Data = {
  table?: TableInfo;
  tables?: TableInfo[];
  columns?: Column[];
  rows?: Record<string, unknown>[];
  page?: number;
  pages?: number;
  total?: number;
  database?: string;
  databaseKey?: string;
  databases?: { key: string; label: string }[];
  source?: string;
  error?: string;
};
type QueryData = {
  rows?: Record<string, unknown>[];
  columns?: string[];
  count?: number;
  truncated?: boolean;
  durationMs?: number;
  error?: string;
};

/** Renderiza la pantalla principal de administración TIC y coordina sus interacciones. */
export default function TicDatabasePage() {
  const [meta, setMeta] = useState<Data>({});
  const [data, setData] = useState<Data>({});
  const [selected, setSelected] = useState('stm_technical_sheets');
  const [databaseKey, setDatabaseKey] = useState('gestion');
  const [page, setPage] = useState(1);
  const [json, setJson] = useState(false);
  const requestKey = JSON.stringify([databaseKey, selected, page]);
  const [loadedKey, setLoadedKey] = useState('');
  const loading = requestKey !== loadedKey;
  const [mode, setMode] = useState<'explorer' | 'sql'>('explorer');
  const [sql, setSql] = useState('SELECT * FROM stm_technical_sheets LIMIT 50');
  const [query, setQuery] = useState<QueryData>({});
  const [querying, setQuerying] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    void fetch(`/api/tic/database?database=${databaseKey}`, { signal: controller.signal, cache: 'no-store' })
      .then(async (r) => (await r.json()) as Data)
      .then((next) => {
        if (controller.signal.aborted) return;
        setMeta(next);
        const first = next.tables?.[0]?.name;
        if (first) setSelected(first);
      })
      .catch(() => { if (!controller.signal.aborted) setMeta({error: 'No se pudo cargar el catálogo.'}); });
    return () => controller.abort();
  }, [databaseKey]);
  useEffect(() => {
    const controller = new AbortController();
    void fetch(
      `/api/tic/database?database=${databaseKey}&table=${encodeURIComponent(selected)}&page=${page}`,
      { cache: 'no-store', signal: controller.signal },
    )
      .then(async (r) => (await r.json()) as Data)
      .then(next => { if (!controller.signal.aborted) setData(next); })
      .catch(() => { if (!controller.signal.aborted) setData({error: 'No se pudieron cargar los datos.'}); })
      .finally(() => { if (!controller.signal.aborted) setLoadedKey(requestKey); });
    return () => controller.abort();
  }, [databaseKey, selected, page, requestKey]);
  const choose = (name: string) => {
    setSelected(name);
    setPage(1);
  };
  const runQuery = async () => {
    setQuerying(true);
    try {
      const response = await fetch('/api/tic/database', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sql, database: databaseKey }),
      });
      setQuery((await response.json()) as QueryData);
    } finally {
      setQuerying(false);
    }
  };
  return (
    <main className="db-page">
      <header>
        <Link href="/tic">
          <ArrowLeft /> TIC
        </Link>
        <p>BASE DE DATOS · DESARROLLADORES</p>
        <h1>
          <Database /> Copia STM
        </h1>
        <span>
          {meta.database || 'gestion-unificada-db'} · {meta.source || 'D1'}
        </span>
      </header>
      {meta.error && <div className="db-error">{meta.error}</div>}
      <div className="db-selector">
        <label htmlFor="database">Base de datos</label>
        <select id="database" value={databaseKey} onChange={(event) => { setDatabaseKey(event.target.value); setPage(1); setQuery({}); }}>
          {(meta.databases || [
            { key: 'gestion', label: 'gestion-unificada-db' },
            { key: 'packing', label: 'paddy-packing-list-db' },
          ]).map((database) => <option key={database.key} value={database.key}>{database.label}</option>)}
        </select>
      </div>
      <nav className="db-modes">
        <button className={mode === 'explorer' ? 'active' : ''} onClick={() => setMode('explorer')}>
          <Table2 /> Explorador visual
        </button>
        <button className={mode === 'sql' ? 'active' : ''} onClick={() => setMode('sql')}>
          <Braces /> Consola SQL
        </button>
        <button className="db-help-button" onClick={() => setHelpOpen(true)}>
          <CircleHelp /> Guía de uso
        </button>
      </nav>
      {helpOpen && (
        <dialog className="db-help" aria-labelledby="db-help-title"
          ref={node => { if (node && !node.open) node.showModal(); }}
          onClose={() => setHelpOpen(false)}
          closedby="any">
            <header>
              <div>
                <p>AYUDA PARA DESARROLLADORES</p>
                <h2 id="db-help-title"><CircleHelp /> Guía de Base de datos</h2>
              </div>
              <button aria-label="Cerrar guía" onClick={() => setHelpOpen(false)}><X /></button>
            </header>
            <div className="db-help-content">
              <article>
                <span>1</span><div><h3>Elige la base</h3><p><b>gestion-unificada-db</b> contiene la gestión general de PaddyTools y la copia importada de STM. <b>paddy-packing-list-db</b> contiene PackingLists, pedidos y sus datos relacionados.</p></div>
              </article>
              <article>
                <span>2</span><div><h3>Explorador visual</h3><p>Selecciona una tabla en la columna izquierda. Podrás recorrer sus registros, consultar el tipo de cada campo y alternar entre vista de tabla y JSON.</p></div>
              </article>
              <article>
                <span>3</span><div><h3>Consola SQL</h3><p>Sirve para buscar, filtrar, ordenar, agrupar o relacionar tablas. Solo admite consultas de lectura <code>SELECT</code> y <code>WITH</code>, con un máximo de 500 filas.</p></div>
              </article>
              <div className="db-help-map">
                <h3>¿Dónde está cada cosa?</h3>
                <table><tbody>
                  <tr><th>Fichas técnicas STM</th><td><code>stm_technical_sheets</code></td></tr>
                  <tr><th>Colores STM</th><td><code>stm_technical_sheet_colors</code></td></tr>
                  <tr><th>Secciones STM</th><td><code>stm_technical_sheet_sections</code></td></tr>
                  <tr><th>PackingLists y pedidos</th><td>Selecciona <code>paddy-packing-list-db</code></td></tr>
                  <tr><th>Resto de módulos PaddyTools</th><td>Selecciona <code>gestion-unificada-db</code></td></tr>
                </tbody></table>
              </div>
              <div className="db-help-examples">
                <h3>Ejemplos SQL</h3>
                <button onClick={() => { setSql('SELECT * FROM stm_technical_sheets LIMIT 50'); setMode('sql'); setHelpOpen(false); }}><code>SELECT * FROM stm_technical_sheets LIMIT 50</code><small>Abrir ejemplo</small></button>
                <button onClick={() => { setSql('SELECT COUNT(*) AS total FROM stm_technical_sheets'); setMode('sql'); setHelpOpen(false); }}><code>SELECT COUNT(*) AS total FROM stm_technical_sheets</code><small>Abrir ejemplo</small></button>
              </div>
              <div className="db-help-note"><b>Importante:</b> esta herramienta es de solo lectura. No permite crear, cambiar ni borrar datos.</div>
            </div>
        </dialog>
      )}
      {mode === 'sql' ? (
        <section className="sql-console">
          <div className="sql-editor-head">
            <div>
              <h2>Consulta SQL</h2>
              <p>Solo lectura · SELECT / WITH · máximo 500 filas</p>
            </div>
            <button onClick={runQuery} disabled={querying || !sql.trim()}>
              <Play /> {querying ? 'Ejecutando…' : 'Ejecutar'}
            </button>
          </div>
          <textarea value={sql} onChange={(event) => setSql(event.target.value)} spellCheck={false} />
          <div className="sql-examples">
            {meta.tables?.map((table) => (
              <button key={table.name} onClick={() => setSql(`SELECT * FROM ${table.name} LIMIT 50`)}>
                {table.name}
              </button>
            ))}
          </div>
          {query.error ? <div className="db-error">{query.error}</div> : query.rows ? (
            <>
              <div className="sql-result-meta">
                {query.count} filas · {query.durationMs} ms{query.truncated ? ' · resultado limitado a 500' : ''}
              </div>
              <div className="db-table-wrap">
                <table>
                  <thead><tr>{query.columns?.map((column) => <th key={column}>{column}</th>)}</tr></thead>
                  <tbody>{query.rows.map((row, index) => (
                    <tr key={index}>{query.columns?.map((column) => <td key={column}>{cellText(row[column])}</td>)}</tr>
                  ))}</tbody>
                </table>
              </div>
            </>
          ) : <div className="sql-empty">Escribe una consulta y pulsa Ejecutar.</div>}
        </section>
      ) : (
      <div className="db-layout">
        <aside>
          <h2>Tablas</h2>
          {meta.tables?.map((table) => (
            <button
              key={table.name}
              className={selected === table.name ? 'active' : ''}
              onClick={() => choose(table.name)}
            >
              <Table2 />
              <span>
                <b>{table.label}</b>
                <small>
                  {table.name} · {table.count.toLocaleString('es-ES')} filas
                </small>
              </span>
            </button>
          ))}
        </aside>
        <section>
          <div className="db-toolbar">
            <div>
              <h2>{data.table?.label || selected}</h2>
              <p>
                {data.total?.toLocaleString('es-ES') || 0} registros · página{' '}
                {data.page || 1} de {data.pages || 1}
              </p>
            </div>
            <button onClick={() => setJson(!json)}>
              <Braces /> {json ? 'Ver tabla' : 'Ver JSON'}
            </button>
          </div>
          {data.error && <div className="db-error">{data.error}</div>}
          {loading ? (
            <div className="db-loading">Cargando registros…</div>
          ) : json ? (
            <pre>{JSON.stringify(data.rows || [], null, 2)}</pre>
          ) : (
            <div className="db-table-wrap">
              <table>
                <thead>
                  <tr>
                    {data.columns?.map((column) => (
                      <th
                        key={column.name}
                        title={`${column.type}${column.pk ? ' · PRIMARY KEY' : ''}`}
                      >
                        {column.name}
                        <small>{column.type}</small>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.rows?.map((row, index) => (
                    <tr key={index}>
                      {data.columns?.map((column) => (
                        <td key={column.name}>
                          {cellText(row[column.name])}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="db-pages">
            <button disabled={page <= 1} onClick={() => setPage(page - 1)}>
              <ChevronLeft /> Anterior
            </button>
            <span>
              {page} / {data.pages || 1}
            </span>
            <button
              disabled={page >= (data.pages || 1)}
              onClick={() => setPage(page + 1)}
            >
              Siguiente <ChevronRight />
            </button>
          </div>
        </section>
      </div>
      )}
    </main>
  );
}
