'use client';

import { useEffect, useRef, useState } from 'react';
import { BarcodeCameraScanner } from '@/components/order-preparation/barcode-camera-scanner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { buildEmailLink, buildWhatsAppLink } from '@/lib/contact-links';
import { buildShippingNote } from '@/lib/delivery-message';
import { foldSearchText, normalizeReferenceInput } from '@/lib/global-search';
import { incidentPreparationItems, type IncidentShipmentItem } from '@/lib/incident-preparation';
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
  const [items, setItems] = useState<IncidentShipmentItem[]>([]);
  const [manual, setManual] = useState({ name: '', code: '', size: '', quantity: '1' });
  const nextItemId = useRef(0);
  const [checked, setChecked] = useState<number[]>([]);
  const [counts, setCounts] = useState<Record<number, number>>({});
  const [barcode, setBarcode] = useState('');
  const [carrier, setCarrier] = useState<'viaxpress' | 'dhl'>('viaxpress');
  const [destination, setDestination] = useState('');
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

  const hasPlannedShipment = Boolean(selected?.shipmentItems?.length);
  const orderItems = incidentPreparationItems(selected?.products ?? []);
  const allChecked = items.length > 0 && items.every((item) => checked.includes(item.id) && Number.isInteger(item.quantity) && item.quantity >= 1 && item.quantity <= 1000);
  const query = foldSearchText(filter);
  const matches = rows.filter((row) => !query || [
    row.orderNumber, row.customerName, row.shipmentSchool || row.school, row.incidentText,
    ...incidentPreparationItems(row.products).flatMap((item) => [item.code, item.name]),
  ].some((value) => foldSearchText(value).includes(query)));

  function open(row: IncidentRecord) {
    const context = 'Incidencia ' + row.orderNumber;
    if (readAutomaticWork(timerKey)?.context !== context) cancelAutomaticWork(timerKey);
    beginAutomaticWork(timerKey, 'envio_incidencias', context);
    setSelected(row);
    setReference('');
    const shipment = incidentPreparationItems(row.shipmentItems ?? []);
    setItems(shipment);
    nextItemId.current = shipment.length ? Math.max(...shipment.map((item) => item.id)) + 1 : 0;
    setManual({ name: '', code: '', size: '', quantity: '1' });
    setChecked([]);
    setCounts({});
    setTracking('');
    setDestination('');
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
      `FECHA: ${row.incidentDate.slice(0, 10)}`, `COLEGIO: ${row.shipmentSchool || row.school}`,
    ], row.orderNumber, 'ESCANEAR INCIDENCIA').catch(() => setNotice('No se pudo abrir la etiqueta.'));
  }

  function addItem(item: Omit<IncidentShipmentItem, 'id'>, mark = false) {
    if (items.length >= 100) return;
    const id = nextItemId.current++;
    setItems((current) => [...current, { ...item, id }]);
    if (mark) setChecked((current) => [...current, id]);
  }

  async function scanProduct(value: string) {
    if (!selected || !value.trim() || busy) return;
    setBusy(true);
    setBarcode('');
    try {
      const response = await fetch('/api/incident-preparation?barcode=' + encodeURIComponent(value), { cache: 'no-store' });
      const product = await response.json() as { article: string; size: string; error?: string };
      if (!response.ok) throw new Error(product.error);
      const candidates = items.filter((item) => !checked.includes(item.id) && Number.isInteger(item.quantity) && item.quantity >= 1 && item.quantity <= 1000 && reservationBarcodeMatches(item, product));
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
    if (!selected || busy || !allChecked || !destination) return;
    if (!window.confirm(destination === 'store' ? '¿Preparar la incidencia para recoger en tienda?' : `¿Confirmas que se ha enviado la incidencia ${selected.orderNumber}?`)) return;
    setBusy(true);
    setNotice('');
    try {
      const response = await fetch('/api/incident-preparation', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: selected.id, items, destination }),
      });
      const data = await response.json() as { error?: string; draftWarning?: string; queued?: boolean };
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
      setNotice((data.queued ? `Incidencia ${selected.orderNumber} preparada para recoger en tienda.` : `Incidencia ${selected.orderNumber} marcada como enviada.`) + timingWarning + (data.draftWarning || ''));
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
        {(selected.shipmentSchool || selected.school) && <p>{selected.shipmentSchool || selected.school}</p>}
        {selected.shipmentNotes && <p className="whitespace-pre-line break-words">{selected.shipmentNotes}</p>}
        <p className="whitespace-pre-line break-words">{selected.incidentText}</p>
        <div className="grid gap-2">
          <h2 className="font-semibold">Prendas que se van a enviar</h2>
          {!hasPlannedShipment && orderItems.length > 0 && <label className="grid gap-1">
            Añadir una prenda del pedido
            <select className="w-full min-w-0 rounded-lg border p-2" value="" disabled={busy || items.length >= 100}
              onChange={(event) => {
                const item = orderItems.find((line) => String(line.id) === event.target.value);
                if (item) addItem(item);
              }}>
              <option value="">Elige solo la prenda que se envía</option>
              {orderItems.map((item) => <option key={item.id} value={item.id}>
                {item.name} · Talla {item.size || '—'} · {item.quantity} uds.
              </option>)}
            </select>
          </label>}
          {!hasPlannedShipment && <details>
            <summary className="cursor-pointer">Añadir prenda a mano</summary>
            <form className="mt-2 grid gap-2 sm:grid-cols-2" onSubmit={(event) => {
              event.preventDefault();
              const quantity = Number(manual.quantity);
              if (!manual.name.trim() || !Number.isInteger(quantity) || quantity < 1 || quantity > 1000) return;
              addItem({ name: manual.name.trim(), code: manual.code.trim(), size: manual.size.trim(), quantity }, true);
              setManual({ name: '', code: '', size: '', quantity: '1' });
            }}>
              <label>Prenda<Input required maxLength={220} value={manual.name} onChange={(event) => setManual({ ...manual, name: event.target.value })} /></label>
              <label>Código (opcional)<Input maxLength={100} value={manual.code} onChange={(event) => setManual({ ...manual, code: event.target.value })} /></label>
              <label>Talla<Input maxLength={50} value={manual.size} onChange={(event) => setManual({ ...manual, size: event.target.value })} /></label>
              <label>Unidades<Input required type="number" min={1} max={1000} value={manual.quantity} onChange={(event) => setManual({ ...manual, quantity: event.target.value })} /></label>
              <Button type="submit" disabled={busy || items.length >= 100}>Añadir y marcar</Button>
            </form>
          </details>}
        </div>
        {items.length > 0 && <>
          <form className="grid gap-2 sm:grid-cols-[1fr_auto_auto]" onSubmit={(event) => { event.preventDefault(); void scanProduct(barcode); }}>
            <Input ref={barcodeInput} aria-label="Código de barras de la prenda" placeholder="Código de barras de la prenda" value={barcode}
              disabled={busy} onChange={(event) => setBarcode(event.target.value)} />
            <Button type="submit" disabled={busy || !barcode.trim()}>Añadir lectura</Button>
            <Button type="button" variant="outline" disabled={busy} onClick={() => setCamera('product')}>Escanear prenda</Button>
          </form>
          <fieldset disabled={busy} className="grid gap-2">
            <legend>Comprueba las prendas con el lector o márcalas a mano.</legend>
            {items.map((item) => <div key={item.id} className="grid min-w-0 gap-2 rounded-lg border p-3"><label className="flex min-w-0 items-start gap-2">
              <input type="checkbox" checked={checked.includes(item.id)} onChange={(event) => {
                const marked = event.target.checked;
                setChecked((current) => marked ? [...current, item.id] : current.filter((id) => id !== item.id));
                if (!marked) setCounts((current) => ({ ...current, [item.id]: 0 }));
              }} />
              <span className="min-w-0 break-words"><b>{checked.includes(item.id) ? 'Comprobada' : 'Marcar a mano'}</b><br />{item.name}{item.code && ' · ' + item.code} · Talla {item.size || '—'} · {item.quantity} uds.
                {counts[item.id] > 0 && <> · Leídas {counts[item.id]}/{item.quantity}</>}
              </span>
            </label>
              {!hasPlannedShipment && <><label className="flex flex-wrap items-center gap-2">Unidades a enviar
                <Input type="number" className="w-24" min={1} max={1000} value={item.quantity || ''}
                  onChange={(event) => {
                    const quantity = Number(event.target.value);
                    setItems((current) => current.map((line) => line.id === item.id ? { ...line, quantity } : line));
                    setChecked((current) => current.filter((id) => id !== item.id));
                    setCounts((current) => ({ ...current, [item.id]: 0 }));
                  }} />
              </label>
              <Button type="button" variant="outline" className="w-fit" onClick={() => {
                setItems((current) => current.filter((line) => line.id !== item.id));
                setChecked((current) => current.filter((id) => id !== item.id));
              }}>Quitar del envío</Button></>}
            </div>)}
          </fieldset>
        </>}
        {!items.length && <p>Añade las prendas indicadas en la incidencia para preparar el envío.</p>}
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
        <label className="grid gap-1">Destino del envío
          <select className="rounded border p-2" value={destination} disabled={busy} onChange={(event) => setDestination(event.target.value)}>
            <option value="">Selecciona el destino</option>
            {(selected.shipmentSchool || selected.school) && <option value="school">Colegio · {selected.shipmentSchool || selected.school}</option>}
            <option value="store">Recoger en tienda</option>
            <option value="other">Domicilio u otro destino</option>
          </select>
        </label>
        <Button type="button" disabled={busy || !allChecked || !destination} onClick={() => void finish()}>{destination === 'store' ? 'Preparar para recoger' : 'Confirmar envío'}</Button>
      </section>}
      <section className="grid gap-2">
        <h2 className="font-bold">Pendientes de envío ({matches.length})</h2>
        {loading ? <p>Cargando incidencias…</p> : !matches.length ? <p>No hay incidencias pendientes que coincidan.</p> : matches.map((row) => (
          <article key={row.id} className={panel + ' sm:grid-cols-[1fr_auto_auto]'}>
            <div className="min-w-0 break-words"><b>{row.orderNumber} · {row.customerName}</b><br />{row.shipmentSchool || row.school} · {row.incidentDate.slice(0, 10)}</div>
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
