'use client';

/**
 * DOCUMENTACIÓN PADDYTOOLS
 * Módulo de interfaz responsable de gestionar devoluciones / recibidas.
 * Consulta esta cabecera y los comentarios de las funciones exportadas antes de modificar el archivo.
 */

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { setRemoteReturnAttended } from '@/lib/dashboard-api';
import { ReturnsNavigation } from '../returns-navigation';

type ReceivedReturn = {
  id: string; orderId: number; orderNumber: string; itemName: string; sku: string | null;
  quantity: number; size: string; receivedAt: string; customer: string; orderDate: string;
  attended: boolean | null;
};
const defaultFilters = { from: '', to: '', status: 'ko', query: '' };
const receivedDate = new Intl.DateTimeFormat('es-ES', { dateStyle: 'short', timeZone: 'Europe/Madrid' });

/** Renderiza la pantalla principal de gestionar devoluciones / recibidas y coordina sus interacciones. */
export default function ReceivedReturnsPage() {
  const [draft, setDraft] = useState(defaultFilters);
  const [filters, setFilters] = useState(defaultFilters);
  const [page, setPage] = useState(0);
  const [rows, setRows] = useState<ReceivedReturn[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [incomplete, setIncomplete] = useState(false);
  const [loading, setLoading] = useState(true);
  const [pendingOrder, setPendingOrder] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const params = new URLSearchParams({ ...filters, page: String(page) });
        const response = await fetch('/api/order-returns?' + params, { cache: 'no-store', signal: controller.signal });
        const data = await response.json() as { rows: ReceivedReturn[]; hasMore: boolean; incomplete: boolean; error?: string };
        if (!response.ok) throw new Error(data.error);
        if (controller.signal.aborted) return;
        if (data.rows.length === 0 && page > 0) { setPage(page - 1); return; }
        setRows(data.rows);
        setHasMore(data.hasMore);
        setIncomplete(data.incomplete);
      } catch (error) {
        if (!controller.signal.aborted) {
          setRows([]);
          setHasMore(false);
          setIncomplete(false);
          setNotice(error instanceof Error ? error.message : 'No se pudo cargar el registro.');
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();
    return () => controller.abort();
  }, [filters, page]);

  async function changeStatus(row: ReceivedReturn, attended: boolean) {
    if (pendingOrder !== null || loading) return;
    setPendingOrder(row.orderId);
    setNotice('');
    try {
      const saved = await setRemoteReturnAttended({ orderId: row.orderId, orderNumber: row.orderNumber, attended });
      const matchesFilter = !filters.status || saved === (filters.status === 'ok');
      setRows((current) => matchesFilter
        ? current.map((item) => item.orderId === row.orderId ? { ...item, attended: saved } : item)
        : current.filter((item) => item.orderId !== row.orderId));
      setNotice(saved === attended ? 'Estado actualizado en WooCommerce.' : 'WooCommerce no confirmó el cambio solicitado.');
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'No se pudo actualizar WooCommerce.');
    } finally {
      setPendingOrder(null);
    }
  }

  async function deleteReturn(row: ReceivedReturn) {
    if (pendingOrder !== null || deletingId !== null || loading) return;
    if (!window.confirm(`¿Eliminar la devolución de ${row.itemName} del pedido ${row.orderNumber}?`)) return;
    setDeletingId(row.id);
    setNotice('');
    try {
      const response = await fetch('/api/order-returns', {
        method: 'DELETE',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id: row.id }),
      });
      const data = await response.json() as { deleted?: boolean; error?: string };
      if (!response.ok || !data.deleted) throw new Error(data.error || 'No se pudo eliminar la devolución.');
      setRows((current) => current.filter((item) => item.id !== row.id));
      setNotice(`Devolución del pedido ${row.orderNumber} eliminada.`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'No se pudo eliminar la devolución.');
    } finally {
      setDeletingId(null);
    }
  }

  function changePage(nextPage: number) {
    setLoading(true);
    setNotice('');
    setPage(nextPage);
  }

  return <>
    <ReturnsNavigation current="received">
      <form className="flex min-w-0 flex-wrap items-end gap-2" onSubmit={(event) => {
        event.preventDefault();
        setNotice('');
        setLoading(true);
        setPage(0);
        setFilters({ ...draft });
      }}>
        <fieldset className="min-w-0 rounded-lg border bg-white p-2">
          <legend className="px-1 text-sm font-semibold">Fecha del pedido original</legend>
          <div className="flex flex-wrap gap-2">
            <label className="grid gap-1 text-sm" htmlFor="returns-from">Desde
              <Input id="returns-from" type="date" value={draft.from} max={draft.to || undefined} onChange={(event) => setDraft({ ...draft, from: event.target.value })} />
            </label>
            <label className="grid gap-1 text-sm" htmlFor="returns-to">Hasta
              <Input id="returns-to" type="date" value={draft.to} min={draft.from || undefined} onChange={(event) => setDraft({ ...draft, to: event.target.value })} />
            </label>
          </div>
        </fieldset>
        <label className="grid gap-1 text-sm font-semibold">Devolución atendida
          <select className="h-8 rounded-lg border bg-white px-2 font-normal" value={draft.status}
            onChange={(event) => setDraft({ ...draft, status: event.target.value })}>
            <option value="">Todas</option>
            <option value="ok">Atendida</option>
            <option value="ko">Pendiente</option>
          </select>
        </label>
        <label className="grid min-w-0 gap-1 text-sm font-semibold" htmlFor="returns-query">Pedido o nombre
          <Input id="returns-query" type="search" maxLength={120} value={draft.query}
            onChange={(event) => setDraft({ ...draft, query: event.target.value })} />
        </label>
        <Button type="submit" disabled={loading || pendingOrder !== null || deletingId !== null}>Buscar</Button>
        <Button type="button" variant="outline" disabled={loading || pendingOrder !== null || deletingId !== null}
          onClick={() => { setDraft(defaultFilters); setFilters({ ...defaultFilters }); changePage(0); }}>Limpiar</Button>
      </form>
    </ReturnsNavigation>
    <section className="grid min-w-0 gap-3 rounded-xl border bg-white p-3">
      <h1 className="text-lg font-bold">Devoluciones recibidas</h1>
      {notice && <output>{notice}</output>}
      {incomplete && <output>WooCommerce no devolvió los datos de algunos pedidos. Sus casillas quedan deshabilitadas y pueden quedar fuera al aplicar filtros.</output>}
      {loading ? <output>Cargando devoluciones…</output> : (
        !rows.length ? <p>No hay devoluciones que coincidan con la búsqueda.</p> : rows.map((row) => (
          <article className="grid min-w-0 gap-2 rounded-lg border p-3" key={row.id}>
            <p className="break-words font-semibold">
              <a className="underline underline-offset-4" href={'/?order=' + encodeURIComponent(row.orderNumber)}>
                Pedido {row.orderNumber}
              </a>
              {row.customer && <> · {row.customer}</>}
            </p>
            <p className="break-words">{row.itemName}{row.sku && <> · {row.sku}</>} · Talla {row.size} · {row.quantity} uds. · Recibida {receivedDate.format(new Date(row.receivedAt))}</p>
            {row.orderDate && <p className="text-sm">Fecha del pedido {row.orderDate.split('-').reverse().join('/')}</p>}
            <label className="flex min-h-11 items-center gap-2">
              <input type="checkbox" checked={row.attended === true} disabled={row.attended === null || pendingOrder !== null || deletingId !== null}
                onChange={(event) => void changeStatus(row, event.target.checked)} />
              Devolución atendida{row.attended === null ? ' · Estado sin confirmar' : pendingOrder === row.orderId ? ' · Guardando…' : ''}
            </label>
            <div>
              <Button type="button" variant="destructive" disabled={pendingOrder !== null || deletingId !== null}
                onClick={() => void deleteReturn(row)}>
                {deletingId === row.id ? 'Eliminando…' : 'Eliminar devolución'}
              </Button>
            </div>
          </article>
        ))
      )}
      {(page > 0 || hasMore) && <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" disabled={loading || page === 0 || pendingOrder !== null} onClick={() => changePage(page - 1)}>Anterior</Button>
        <Button type="button" variant="outline" disabled={loading || !hasMore || pendingOrder !== null} onClick={() => changePage(page + 1)}>Siguiente</Button>
      </div>}
    </section>
  </>;
}
