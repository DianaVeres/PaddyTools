'use client';

import { useEffect, useRef, useState } from 'react';
import { BarcodeCameraScanner } from '@/components/order-preparation/barcode-camera-scanner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { buildEmailLink, buildWhatsAppLink } from '@/lib/contact-links';
import { buildShippingNote } from '@/lib/delivery-message';
import { foldSearchText, normalizeReferenceInput } from '@/lib/global-search';
import { incidentPreparationItems } from '@/lib/incident-preparation';
import type { IncidentRecord } from '@/lib/incident-record';
import { beginAutomaticWork, cancelAutomaticWork, completeAutomaticWork, readAutomaticWork } from '@/lib/kpi-auto-timer';
import { printStandaloneLabel } from '@/lib/label-print';
import { reservationBarcodeMatches } from '@/lib/reservation-preparation';
import '../../preparar-pedidos/preparar-pedidos.css';

const timerKey = 'preparar-envio-incidencias';
const panel = 'grid min-w-0 gap-3 rounded-xl border bg-white p-3';

export default function PrepareIncidentsPage() {
  const [rows, setRows] = useState<IncidentRecord[]>([]);
  const [filter, setFilter] = useState('');
  const [reference, setReference] = useState('');
  const [selected, setSelected] = useState<IncidentRecord | null>(null);
  const [checked, setChecked] = useState<number[]>([]);
  const [counts, setCounts] = useState<Record<number, number>>({});
  const [barcode, setBarcode] = useState('');
  const [carrier, setCarrier] = useState<'viaxpress' | 'dhl'>('viaxpress');
  const [tracking, setTracking] = useState('');
  const [showNotice, setShowNotice] = useState(false);
  const [camera, setCamera] = useState<'incident' | 'product' | 'shipment' | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const barcodeInput = useRef<HTMLInputElement>(null);
  const detail = useRef<HTMLElement>(null);

  async function load() {
    setLoading(true);
    setNotice('');
    try {
      const response = await fetch('/api/incident-preparation', { cache: 'no-store' });
      const data = await response.json() as { rows?: IncidentRecord[]; error?: string };
      if (!response.ok) throw new Error(data.error);
      const pending = data.rows ?? [];
      setRows(pending);
      if (selected && !pending.some((row) => row.id === selected.id)) {
        cancelAutomaticWork(timerKey);
        setSelected(null);
      }
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'No se pudo cargar el listado.');
    } finally { setLoading(false); }
  }

  useEffect(() => { void load(); }, []);
  useEffect(() => { if (selected) detail.current?.scrollIntoView({ block: 'start' }); }, [selected]);

  const items = incidentPreparationItems(selected?.products ?? []);
  const query = foldSearchText(filter);
  const matches = rows.filter((row) => !query || [
    row.orderNumber, row.customerName, row.school, row.incidentText,
    ...incidentPreparationItems(row.products).flatMap((item) => [item.code, item.name]),
  ].some((value) => foldSearchText(value).includes(query)));

  function open(row: IncidentRecord) {
    const context = 'Incidencia ' + row.orderNumber;
    if (readAutomaticWork(timerKey)?.context !== context) cancelAutomaticWork(timerKey);
    beginAutomaticWork(timerKey, 'envio_incidencias', context);
    setSelected(row);
    setReference('');
    setChecked([]);
    setCounts({});
    setTracking('');
    setBarcode('');
    setShowNotice(false);
    setNotice('');
  }

  function openReference(value: string) {
    const key = normalizeReferenceInput(value);
    const found = rows.filter((row) => normalizeReferenceInput(row.orderNumber) === key);
    if (found.length === 1) open(found[0]);
    else {
      setFilter(value.trim());
      setNotice(found.length ? 'Hay varias incidencias con esa referencia. Elige la correcta en el listado.' : 'No hay un envío pendiente para esa referencia.');
    }
  }

  function print(row: IncidentRecord) {
    void printStandaloneLabel([
      `INCIDENCIA ${row.orderNumber}`, `NOMBRE: ${row.customerName}`,
      `FECHA: ${row.incidentDate.slice(0, 10)}`, `COLEGIO: ${row.school}`,
    ], row.orderNumber, 'ESCANEAR INCIDENCIA').catch(() => setNotice('No se pudo abrir la etiqueta.'));
  }

  async function scanProduct(value: string) {
    if (!selected || !value.trim() || busy) return;
    setBusy(true);
    setBarcode('');
    try {
      const response = await fetch('/api/incident-preparation?barcode=' + encodeURIComponent(value), { cache: 'no-store' });
      const product = await response.json() as { article: string; size: string; error?: string };
      if (!response.ok) throw new Error(product.error);
      const candidates = items.filter((item) => !checked.includes(item.id) && reservationBarcodeMatches(item, product));
      if (candidates.length !== 1)
        throw new Error(candidates.length ? 'Hay varias líneas para ese código. Marca la que corresponda manualmente.' : 'La prenda o talla no coincide con las líneas pendientes.');
      const item = candidates[0];
      const count = (counts[item.id] ?? 0) + 1;
      setCounts((current) => ({ ...current, [item.id]: count }));
      if (count === item.quantity) setChecked((current) => [...current, item.id]);
      setNotice(`${item.name} · ${count}/${item.quantity} unidades leídas.`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'No se pudo leer el código.');
    } finally {
      setBusy(false);
      requestAnimationFrame(() => barcodeInput.current?.focus());
    }
  }

  async function finish() {
    if (!selected || busy || (items.length && !checked.length)) return;
    if (!window.confirm(`¿Confirmas que se ha enviado la incidencia ${selected.orderNumber}?`)) return;
    setBusy(true);
    setNotice('');
    try {
      const response = await fetch('/api/incident-preparation', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: selected.id }),
      });
      const data = await response.json() as { error?: string };
      if (!response.ok) throw new Error(data.error);
      setRows((current) => current.filter((row) => row.id !== selected.id));
      setSelected(null);
      let timingWarning = '';
      try {
        await completeAutomaticWork(timerKey, {
          orders: 1, products: items.filter((item) => checked.includes(item.id)).reduce((sum, item) => sum + item.quantity, 0),
        });
      } catch {
        cancelAutomaticWork(timerKey);
        timingWarning = ' No se pudo registrar la medición en KPIs.';
      }
      setNotice(`Incidencia ${selected.orderNumber} marcada como enviada.` + timingWarning);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'No se pudo confirmar el envío.');
    } finally { setBusy(false); }
  }

  const message = selected && tracking.trim() ? buildShippingNote(carrier, tracking).replace('Su pedido está preparado para ser enviado.', 'Su incidencia está preparada para ser enviada.') : '';
  const mail = selected && message ? buildEmailLink(selected.customerEmail, 'Envío de la incidencia ' + selected.orderNumber, message) : null;
  const whatsapp = selected && message ? buildWhatsAppLink(selected.customerPhone, message) : null;

  return <main className="order-preparation-page min-h-screen">
    <header className="order-preparation-topbar">
      <a href="/incidencias">← Incidencias</a><strong>Preparar incidencias</strong>
    </header>
    <div className="order-preparation-shell grid gap-3">
      <section className={panel}>
        <label className="grid gap-1">Referencia, artículo, cliente o colegio
          <Input value={filter} onChange={(event) => setFilter(event.target.value)} />
        </label>
        <form className="grid gap-2 sm:grid-cols-[1fr_auto_auto]" onSubmit={(event) => { event.preventDefault(); openReference(reference); }}>
          <Input aria-label="Referencia de incidencia" placeholder="Escanea el QR o escribe la referencia" value={reference} onChange={(event) => setReference(event.target.value)} />
          <Button type="submit" disabled={loading || busy || !reference.trim()}>Abrir incidencia</Button>
          <Button type="button" variant="outline" disabled={loading || busy} onClick={() => setCamera('incident')}>Escanear QR</Button>
        </form>
        <Button type="button" variant="outline" disabled={loading || busy} onClick={() => void load()}>Actualizar listado</Button>
      </section>
      {notice && <p className="rounded-lg bg-white p-3" role="status">{notice}</p>}
      {selected && <section ref={detail} className={panel}>
        <h1 className="text-lg font-bold">{selected.orderNumber} · {selected.customerName}</h1>
        {selected.school && <p>{selected.school}</p>}
        <p className="whitespace-pre-line break-words">{selected.incidentText}</p>
        {items.length > 0 && <>
          <form className="grid gap-2 sm:grid-cols-[1fr_auto_auto]" onSubmit={(event) => { event.preventDefault(); void scanProduct(barcode); }}>
            <Input ref={barcodeInput} aria-label="Código de barras de la prenda" placeholder="Código de barras de la prenda" value={barcode}
              disabled={busy} onChange={(event) => setBarcode(event.target.value)} />
            <Button type="submit" disabled={busy || !barcode.trim()}>Añadir lectura</Button>
            <Button type="button" variant="outline" disabled={busy} onClick={() => setCamera('product')}>Escanear prenda</Button>
          </form>
          <fieldset disabled={busy} className="grid gap-2">
            <legend>Artículos de referencia. Marca los que van en el envío.</legend>
            {items.map((item) => <label key={item.id} className="flex items-start gap-2 rounded-lg border p-3">
              <input type="checkbox" checked={checked.includes(item.id)} onChange={(event) => {
                const marked = event.target.checked;
                setChecked((current) => marked ? [...current, item.id] : current.filter((id) => id !== item.id));
                if (!marked) setCounts((current) => ({ ...current, [item.id]: 0 }));
              }} />
              <span className="min-w-0 break-words">{item.name} · {item.code} · Talla {item.size || '—'} · {item.quantity} uds.
                {counts[item.id] > 0 && <> · Leídas {counts[item.id]}/{item.quantity}</>}
              </span>
            </label>)}
          </fieldset>
        </>}
        {!items.length && <p>Revisa la descripción para confirmar qué se envía.</p>}
        <Button type="button" variant="outline" onClick={() => setShowNotice(!showNotice)}>{showNotice ? 'Ocultar aviso' : 'Preparar aviso de envío a domicilio'}</Button>
        {showNotice && <div className="grid gap-2">
          <label className="grid gap-1">Transportista
            <select className="rounded border p-2" value={carrier} onChange={(event) => setCarrier(event.target.value === 'dhl' ? 'dhl' : 'viaxpress')}>
              <option value="viaxpress">ViaXpress</option><option value="dhl">DHL</option>
            </select>
          </label>
          <label className="grid gap-1">Número de seguimiento<Input value={tracking} onChange={(event) => setTracking(event.target.value)} /></label>
          <Button type="button" variant="outline" disabled={busy} onClick={() => setCamera('shipment')}>Escanear etiqueta de envío</Button>
          {message && <p className="whitespace-pre-line break-words rounded border p-3">{message}</p>}
          {mail && <a className="underline" href={mail}>Abrir correo</a>}
          {whatsapp && <a className="underline" href={whatsapp} target="_blank" rel="noopener noreferrer">Abrir WhatsApp</a>}
          {message && !mail && !whatsapp && <p>Esta incidencia no tiene un contacto válido para el aviso.</p>}
        </div>}
        <Button type="button" disabled={busy || (items.length > 0 && !checked.length)} onClick={() => void finish()}>Confirmar envío</Button>
      </section>}
      <section className="grid gap-2">
        <h2 className="font-bold">Pendientes de envío ({matches.length})</h2>
        {loading ? <p>Cargando incidencias…</p> : !matches.length ? <p>No hay incidencias pendientes que coincidan.</p> : matches.map((row) => (
          <article key={row.id} className={panel + ' sm:grid-cols-[1fr_auto_auto]'}>
            <div className="min-w-0 break-words"><b>{row.orderNumber} · {row.customerName}</b><br />{row.school} · {row.incidentDate.slice(0, 10)}</div>
            <Button type="button" disabled={busy} variant="outline" onClick={() => open(row)}>Abrir</Button>
            <Button type="button" variant="outline" onClick={() => print(row)}>Imprimir etiqueta</Button>
          </article>
        ))}
      </section>
    </div>
    {camera && <BarcodeCameraScanner target={camera} onClose={() => setCamera(null)} onScan={(code) => {
      if (camera === 'incident') openReference(code);
      else if (camera === 'product') void scanProduct(code);
      else setTracking(code.trim());
      setCamera(null);
    }} />}
  </main>;
}
