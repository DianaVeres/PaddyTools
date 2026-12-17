'use client';

import { useEffect, useState } from 'react';
import { StorePickupDialog } from '@/components/order-preparation/store-pickup-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { foldSearchText } from '@/lib/global-search';
import '../preparar-pedidos/preparar-pedidos.css';

type Pickup = { id: string; orderNumber: string; customerName: string; details: string[] } &
  ({ kind: 'pedido'; orderId: number; completedAt: string } | { kind: 'reserva' | 'incidencia' });
const labels = { pedido: 'Pedido', reserva: 'Reserva', incidencia: 'Incidencia' };

export default function StorePickupsPage() {
  const [rows, setRows] = useState<Pickup[]>([]);
  const [selected, setSelected] = useState<Pickup | null>(null);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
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

  const key = foldSearchText(query);
  const visible = rows.filter((row) => foldSearchText(row.orderNumber).includes(key) || foldSearchText(row.customerName).includes(key));

  return <main className="order-preparation-page min-h-screen">
    <header className="order-preparation-topbar"><a href="/">← PaddyTools</a><strong>Recogidas en tienda</strong></header>
    <div className="order-preparation-shell grid gap-3">
      <section className="grid gap-3 rounded-xl border bg-white p-3">
        <h1 className="text-xl font-bold">Pendientes de recoger</h1>
        <div className="flex flex-wrap items-end gap-2">
          <label className="grid min-w-0 flex-1 gap-1">Referencia o nombre del cliente
            <Input value={query} onChange={(event) => setQuery(event.target.value)} />
          </label>
          <Button type="button" variant="outline" disabled={loading} onClick={() => void load()}>Actualizar</Button>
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
            <Button type="button" className="min-h-11" onClick={() => setSelected(row)}>Recoger</Button>
          </article>)}
      </section>
    </div>
    {selected && <StorePickupDialog order={selected} onClose={() => setSelected(null)} onSaved={() => {
      setRows((current) => current.filter((row) => row.id !== selected.id || row.kind !== selected.kind));
      setNotice('Recogida archivada. El justificante está en la ficha.');
    }} />}
  </main>;
}
