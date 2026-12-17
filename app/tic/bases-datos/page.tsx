'use client';

import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Braces,
  ChevronLeft,
  ChevronRight,
  Database,
  Play,
  Table2,
} from 'lucide-react';
import '../tic.css';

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

export default function TicDatabasePage() {
  const [meta, setMeta] = useState<Data>({});
  const [data, setData] = useState<Data>({});
  const [selected, setSelected] = useState('stm_technical_sheets');
  const [databaseKey, setDatabaseKey] = useState('gestion');
  const [page, setPage] = useState(1);
  const [json, setJson] = useState(false);
  const [loading, setLoading] = useState(true);
  const [mode, setMode] = useState<'explorer' | 'sql'>('explorer');
  const [sql, setSql] = useState('SELECT * FROM stm_technical_sheets LIMIT 50');
  const [query, setQuery] = useState<QueryData>({});
  const [querying, setQuerying] = useState(false);
  useEffect(() => {
    void fetch(`/api/tic/database?database=${databaseKey}`, { cache: 'no-store' })
      .then(async (r) => (await r.json()) as Data)
      .then((next) => {
        setMeta(next);
        const first = next.tables?.[0]?.name;
        if (first) setSelected(first);
      });
  }, [databaseKey]);
  useEffect(() => {
    setLoading(true);
    void fetch(
      `/api/tic/database?database=${databaseKey}&table=${encodeURIComponent(selected)}&page=${page}`,
      { cache: 'no-store' },
    )
      .then(async (r) => (await r.json()) as Data)
      .then(setData)
      .finally(() => setLoading(false));
  }, [databaseKey, selected, page]);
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
        <a href="/tic">
          <ArrowLeft /> TIC
        </a>
        <p>BASE DE DATOS · DESARROLLADORES</p>
        <h1>
          <Database /> Copia STM
        </h1>
        <span>
          {meta.database || 'gestion-unificada-db'} · {meta.source || 'D1'}
        </span>
      </header>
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
      </nav>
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
                    <tr key={index}>{query.columns?.map((column) => <td key={column}>{typeof row[column] === 'object' ? JSON.stringify(row[column]) : String(row[column] ?? '')}</td>)}</tr>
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
                          {typeof row[column.name] === 'object'
                            ? JSON.stringify(row[column.name])
                            : String(row[column.name] ?? '')}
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
