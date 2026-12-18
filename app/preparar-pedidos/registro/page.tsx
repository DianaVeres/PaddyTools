'use client';

/**
 * DOCUMENTACIÓN PADDYTOOLS
 * Módulo de interfaz responsable de preparar pedidos / registro.
 * Consulta esta cabecera y los comentarios de las funciones exportadas antes de modificar el archivo.
 */

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import '../preparar-pedidos.css';

type Row = { id: string; kind: 'pedido' | 'reserva' | 'incidencia'; orderNumber: string; customerName: string; units: number; products: number;
  completedByName: string; completedAt: string; archivedAt: string | null; treatment: string; wooStatus: string };
const empty = { from: '', to: '', query: '', kind: '' };
const date = new Intl.DateTimeFormat('es-ES', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Madrid' });
const kinds = { pedido: 'Pedido', reserva: 'Reserva', incidencia: 'Incidencia' };
const statuses: Record<string, string> = {
  'dispatch-prepared': 'Preparado', 'dispatch-sent': 'Enviado',
  'dispatch-store': 'Disponible en tienda', 'dispatch-collected': 'Recogido en tienda',
  'dispatch-undone': 'Preparación deshecha',
  'school-ready': 'Pedido preparado', 'store-ready': 'Disponible en tienda',
  'sent': 'Enviado', 'total-reservation': 'Reserva Total', 'manual-review': 'Revisión manual',
  'manual-home-delivery': 'Pendiente de envío', 'manual-home-reservation': 'Envío con reserva pendiente',
  'manual-reservation': 'Reserva pendiente de revisión',
};

/** Renderiza la pantalla principal de preparar pedidos / registro y coordina sus interacciones. */
export default function PreparedOrdersHistory() {
  const [draft, setDraft] = useState(empty);
  const [filters, setFilters] = useState(empty);
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<Row[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    async function load() {
      try {
        const response = await fetch('/api/order-preparation/history?' + new URLSearchParams({ ...filters, page: String(page) }),
          { cache: 'no-store', signal: controller.signal });
        const data = await response.json() as { rows: Row[]; hasMore: boolean; error?: string };
        if (!response.ok) throw new Error(data.error);
        if (!controller.signal.aborted) { setRows(data.rows); setHasMore(data.hasMore); }
      } catch (error) {
        if (!controller.signal.aborted) setError(error instanceof Error ? error.message : 'No se pudo cargar el registro.');
      } finally { if (!controller.signal.aborted) setLoading(false); }
    }
    void load();
    return () => controller.abort();
  }, [filters, page]);

  return <main className="order-preparation-page min-h-screen">
    <header className="order-preparation-topbar"><a href="/preparar-pedidos">← Preparar pedidos</a><strong>Registro de preparados</strong></header>
    <div className="order-preparation-shell grid gap-3">
      <form className="flex flex-wrap items-end gap-3 rounded-xl border bg-white p-3" onSubmit={(event) => {
        event.preventDefault(); setPage(1); setFilters({ ...draft });
      }}>
        <label className="grid gap-1">Desde<Input type="date" value={draft.from} max={draft.to || undefined}
          onChange={(event) => setDraft({ ...draft, from: event.target.value })} /></label>
        <label className="grid gap-1">Hasta<Input type="date" value={draft.to} min={draft.from || undefined}
          onChange={(event) => setDraft({ ...draft, to: event.target.value })} /></label>
        <label className="grid min-w-0 gap-1">Referencia o cliente<Input type="search" value={draft.query} maxLength={120}
          onChange={(event) => setDraft({ ...draft, query: event.target.value })} /></label>
        <label className="grid gap-1">Tipo
          <select className="h-9 rounded-md border bg-white px-2" value={draft.kind}
            onChange={(event) => setDraft({ ...draft, kind: event.target.value })}>
            <option value="">Todos</option>
            <option value="pedido">Pedidos</option>
            <option value="reserva">Reservas</option>
            <option value="incidencia">Incidencias</option>
          </select>
        </label>
        <Button type="submit">Buscar</Button>
        <Button type="button" variant="outline" onClick={() => { setDraft(empty); setFilters({ ...empty }); setPage(1); }}>Limpiar</Button>
      </form>
      <section className="grid gap-2 rounded-xl border bg-white p-3" aria-label="Registro de preparados">
        {error ? <p role="alert">{error}</p> : loading ? <p role="status">Cargando registro…</p> : !rows.length
          ? <p>No hay preparaciones para esta búsqueda.</p> : rows.map((row) => (
            <article key={row.id} className="grid min-w-0 gap-1 rounded-lg border p-3">
              <p className="break-words"><a className="font-semibold underline" href={'/?order=' + encodeURIComponent(row.orderNumber)}>
                {kinds[row.kind]} {row.orderNumber}</a>{row.customerName && ' · ' + row.customerName}</p>
              <p>{date.format(new Date(row.completedAt))} · {row.completedByName || 'Usuario sin indicar'} · {row.units} uds.</p>
              <p>{row.treatment === 'store-ready' && row.archivedAt ? 'Pedido entregado' : statuses[row.treatment] || row.wooStatus}
                {row.archivedAt && ' · Archivado'}</p>
            </article>
          ))}
        {(page > 1 || hasMore) && <nav aria-label="Páginas del registro" className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" disabled={loading || page === 1} onClick={() => setPage(page - 1)}>Anterior</Button>
          <span>Página {page}</span>
          <Button type="button" variant="outline" disabled={loading || !hasMore} onClick={() => setPage(page + 1)}>Siguiente</Button>
        </nav>}
      </section>
    </div>
  </main>;
}
