'use client';

import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Braces,
  ChevronLeft,
  ChevronRight,
  Database,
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
  source?: string;
  error?: string;
};

export default function TicDatabasePage() {
  const [meta, setMeta] = useState<Data>({});
  const [data, setData] = useState<Data>({});
  const [selected, setSelected] = useState('stm_technical_sheets');
  const [page, setPage] = useState(1);
  const [json, setJson] = useState(false);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    void fetch('/api/tic/database')
      .then(async (r) => (await r.json()) as Data)
      .then(setMeta);
  }, []);
  useEffect(() => {
    setLoading(true);
    void fetch(
      `/api/tic/database?table=${encodeURIComponent(selected)}&page=${page}`,
      { cache: 'no-store' },
    )
      .then(async (r) => (await r.json()) as Data)
      .then(setData)
      .finally(() => setLoading(false));
  }, [selected, page]);
  const choose = (name: string) => {
    setSelected(name);
    setPage(1);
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
    </main>
  );
}
