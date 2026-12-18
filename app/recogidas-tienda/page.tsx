'use client';

/**
 * DOCUMENTACIÓN PADDYTOOLS
 * Módulo de interfaz responsable de recogidas tienda.
 * Consulta esta cabecera y los comentarios de las funciones exportadas antes de modificar el archivo.
 */

import { useEffect, useMemo, useState } from 'react';
import { StorePickupDialog } from '@/components/order-preparation/store-pickup-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { foldSearchText } from '@/lib/global-search';
import '../preparar-pedidos/preparar-pedidos.css';

type Pickup = { id: string; orderNumber: string; customerName: string; details: string[] } &
  ({ kind: 'pedido'; orderId: number; completedAt: string } |
    { kind: 'reserva'; needsMondaySync?: boolean; canUndoPreparation?: boolean; undoPending?: boolean } | { kind: 'incidencia' });
const labels = { pedido: 'Pedido', reserva: 'Reserva', incidencia: 'Incidencia' };

/** Renderiza la pantalla principal de recogidas tienda y coordina sus interacciones. */
export default function StorePickupsPage() {
  const [rows, setRows] = useState<Pickup[]>([]);
  const [selected, setSelected] = useState<Pickup | null>(null);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [syncingId, setSyncingId] = useState('');
  const [undoingId, setUndoingId] = useState('');
  const [notice, setNotice] = useState('');

  async function load(signal?: AbortSignal) {
    setLoading(true);
    setNotice('');
    try {
      const response = await fetch('/api/store-pickups', { cache: 'no-store', signal });
      const data = await response.json() as { rows?: Pickup[]; warning?: string; error?: string };
      if (!response.ok) throw new Error(data.error);
      if (signal?.aborted) return;
      setRows(data.rows || []);
      setNotice(data.warning || '');
    } catch (error) {
      if (!signal?.aborted) setNotice(error instanceof Error ? error.message : 'No se pudo cargar el registro.');
    } finally { if (!signal?.aborted) setLoading(false); }
  }

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, []);

  async function syncWithMonday(row: Pickup) {
    setSyncingId(row.id);
    setNotice('');
    try {
      const response = await fetch('/api/store-pickups', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id: row.id }),
      });
      const data = await response.json() as { error?: string };
      if (!response.ok) throw new Error(data.error || 'No se pudo sincronizar la reserva con Monday.');
      setRows((current) => current.map((pickup) => pickup.kind === 'reserva' && pickup.id === row.id
        ? { ...pickup, needsMondaySync: false } : pickup));
      setNotice(`Reserva ${row.orderNumber} marcada en Monday como preparada para recoger.`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'No se pudo sincronizar la reserva con Monday.');
    } finally { setSyncingId(''); }
  }

  async function undoPreparation(row: Pickup) {
    if (!window.confirm(`¿Deshacer la preparación de ${row.orderNumber}? Las prendas pendientes volverán a Preparar reservas.`)) return;
    setUndoingId(row.id);
    setNotice('');
    try {
      const response = await fetch('/api/store-pickups', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id: row.id, action: 'undo-preparation' }),
      });
      const data = await response.json() as { error?: string };
      if (!response.ok) throw new Error(data.error || 'No se pudo deshacer la preparación.');
      await load();
      setNotice(`Reserva ${row.orderNumber} devuelta a Preparar reservas y marcada en Monday como PARA PREPARAR.`);
    } catch (error) {
      await load();
      setNotice(error instanceof Error ? error.message : 'No se pudo deshacer la preparación.');
    } finally { setUndoingId(''); }
  }

  const searchRows = useMemo(() => rows.map((row) => ({
    row,
    reference: foldSearchText(row.orderNumber),
    customer: foldSearchText(row.customerName),
  })), [rows]);
  const visible = useMemo(() => {
    const key = foldSearchText(query);
    if (!key) return rows;
    return searchRows.filter(({ reference, customer }) => reference.includes(key) || customer.includes(key))
      .map(({ row }) => row);
  }, [query, rows, searchRows]);
  const changing = Boolean(syncingId || undoingId);

  return <main className="order-preparation-page min-h-screen">
    <header className="order-preparation-topbar"><a href="/">← PaddyTools</a><strong>Recogidas en tienda</strong></header>
    <div className="order-preparation-shell grid gap-3">
      <section className="grid gap-3 rounded-xl border bg-white p-3">
        <h1 className="text-xl font-bold">Pendientes de recoger</h1>
        <div className="flex flex-wrap items-end gap-2">
          <label className="grid min-w-0 flex-1 gap-1">Referencia o nombre del cliente
            <Input value={query} onChange={(event) => setQuery(event.target.value)} />
          </label>
          <Button type="button" variant="outline" disabled={loading || changing} onClick={() => void load()}>Actualizar</Button>
        </div>
        {notice && <p role="status">{notice}</p>}
        {loading ? <p>Cargando recogidas…</p> : !visible.length ? <p>No hay recogidas pendientes para esta búsqueda.</p> :
          visible.map((row) => <article key={row.kind + ':' + row.id} className="grid gap-2 rounded-lg border p-3 sm:grid-cols-[minmax(0,1fr)_auto]">
            <div className="min-w-0 break-words">
              <strong>{labels[row.kind]} {row.orderNumber} · {row.customerName || 'Sin nombre'}</strong>
              {row.details.length > 0 && <details><summary>Ver prendas</summary><ul className="list-disc pl-5">
                {row.details.map((item, index) => <li className="whitespace-pre-line" key={index}>{item}</li>)}
              </ul></details>}
            </div>
            <div className="flex flex-wrap gap-2">
              {row.kind === 'reserva' && row.needsMondaySync && !row.undoPending && <Button type="button" variant="outline"
                className="min-h-11" disabled={changing} onClick={() => void syncWithMonday(row)}>
                {syncingId === row.id ? 'Sincronizando…' : 'Sincronizar con Monday'}
              </Button>}
              {row.kind === 'reserva' && row.canUndoPreparation && <Button type="button" variant="outline"
                className="min-h-11" disabled={changing} onClick={() => void undoPreparation(row)}>
                {undoingId === row.id ? 'Deshaciendo…' : 'Deshacer preparación'}
              </Button>}
              <Button type="button" className="min-h-11" disabled={changing || (row.kind === 'reserva' && row.undoPending)}
                onClick={() => setSelected(row)}>Recoger</Button>
            </div>
          </article>)}
      </section>
    </div>
    {selected && <StorePickupDialog order={selected} onClose={() => setSelected(null)} onSaved={() => {
      setRows((current) => current.filter((row) => row.id !== selected.id || row.kind !== selected.kind));
      setNotice('Recogida archivada. El justificante está en la ficha.');
    }} />}
  </main>;
}
