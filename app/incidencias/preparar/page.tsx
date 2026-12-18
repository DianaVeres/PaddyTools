'use client';

/**
 * DOCUMENTACIÓN PADDYTOOLS
 * Módulo de interfaz responsable de incidencias / preparar.
 * Consulta esta cabecera y los comentarios de las funciones exportadas antes de modificar el archivo.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { PreparationNavigation, registerCatalogPreparationScan, PreparationProduct, PreparationScanner, PreparationScanAlert } from '@/components/order-preparation/preparation-products';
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

/** Renderiza la pantalla principal de incidencias / preparar y coordina sus interacciones. */
export default function PrepareIncidentsPage() {
  const [rows, setRows] = useState<IncidentRecord[]>([]);
  const [filter, setFilter] = useState('');
  const [reference, setReference] = useState('');
  const [selected, setSelected] = useState<IncidentRecord | null>(null);
  const [items, setItems] = useState<IncidentShipmentItem[]>([]);
  const [manual, setManual] = useState({ name: '', code: '', size: '', quantity: '1' });
  const nextItemId = useRef(0);
  const [scanAlert, setScanAlert] = useState<{ title: string; message: string } | null>(null);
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
  const scanInFlight = useRef(false);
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
  useEffect(() => {
    if (!selected) return;
    barcodeInput.current?.focus({ preventScroll: true });
    detail.current?.scrollIntoView({ block: 'start' });
  }, [selected]);

  const hasPlannedShipment = Boolean(selected?.shipmentItems?.length);
  const orderItems = useMemo(() => incidentPreparationItems(selected?.products ?? []), [selected]);
  const allChecked = items.length > 0 && items.every((item) => counts[item.id] === item.quantity && item.quantity >= 1 && item.quantity <= 1000);
  const query = foldSearchText(filter);
  const searchRows = useMemo(() => rows.map((row) => ({
    row,
    fields: [
      row.orderNumber, row.customerName, row.shipmentSchool || row.school, row.incidentText,
      ...incidentPreparationItems(row.products).flatMap((item) => [item.code, item.name]),
    ].map(foldSearchText),
  })), [rows]);
  const matches = useMemo(() => query
    ? searchRows.filter(({ fields }) => fields.some((value) => value.includes(query))).map(({ row }) => row)
    : rows,
  [query, rows, searchRows]);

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
    setScanAlert(null);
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

  function addItem(item: Omit<IncidentShipmentItem, 'id'>) {
    if (items.length >= 100) return;
    const id = nextItemId.current++;
    setItems((current) => [...current, { ...item, id }]);
  }

  function setPrepared(id: number, count: number) {
    setCounts((current) => ({ ...current, [id]: count }));
  }

  async function scanProduct(value: string) {
    if (!selected || !value.trim() || busy || scanInFlight.current || scanAlert) return;
    scanInFlight.current = true;
    setBusy(true);
    setBarcode('');
    try {
      const result = await registerCatalogPreparationScan(
        '/api/incident-preparation', value, items, reservationBarcodeMatches,
        (item) => item.quantity - (counts[item.id] ?? 0),
        'La prenda o la talla no coincide con este envío.',
      );
      if ('item' in result) setPrepared(result.item.id, (counts[result.item.id] ?? 0) + 1);
      else setScanAlert(result);
    } finally {
      scanInFlight.current = false;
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
      const data = await response.json() as { error?: string; queued?: boolean };
      if (!response.ok) throw new Error(data.error);
      setRows((current) => current.filter((row) => row.id !== selected.id));
      setSelected(null);
      let timingWarning = '';
      try {
        await completeAutomaticWork(timerKey, {
          orders: 1, products: items.reduce((sum, item) => sum + item.quantity, 0),
        });
      } catch {
        cancelAutomaticWork(timerKey);
        timingWarning = ' No se pudo registrar la medición en KPIs.';
      }
      setNotice((data.queued ? `Incidencia ${selected.orderNumber} preparada para recoger en tienda.` : `Incidencia ${selected.orderNumber} marcada como enviada.`) + timingWarning);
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
      <PreparationNavigation current="incidencias" />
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
              addItem({ name: manual.name.trim(), code: manual.code.trim(), size: manual.size.trim(), quantity });
              setManual({ name: '', code: '', size: '', quantity: '1' });
            }}>
              <label>Prenda<Input required maxLength={220} value={manual.name} onChange={(event) => setManual({ ...manual, name: event.target.value })} /></label>
              <label>Código (opcional)<Input maxLength={100} value={manual.code} onChange={(event) => setManual({ ...manual, code: event.target.value })} /></label>
              <label>Talla<Input maxLength={50} value={manual.size} onChange={(event) => setManual({ ...manual, size: event.target.value })} /></label>
              <label>Unidades<Input required type="number" min={1} max={1000} value={manual.quantity} onChange={(event) => setManual({ ...manual, quantity: event.target.value })} /></label>
              <Button type="submit" disabled={busy || items.length >= 100}>Añadir prenda</Button>
            </form>
          </details>}
        </div>
        {items.length > 0 && <>
          <PreparationScanner inputRef={barcodeInput} value={barcode} onChange={setBarcode}
            onScan={(code) => void scanProduct(code)} onCamera={() => setCamera('product')} disabled={busy || Boolean(scanAlert)} />
          <div className="preparation-product-list">
            {items.map((item) => <PreparationProduct key={item.id} name={item.name} code={item.code}
              size={item.size} quantity={item.quantity} prepared={counts[item.id] ?? 0}
              disabled={busy || Boolean(scanAlert)} onChange={(count) => setPrepared(item.id, count)}
              actions={!hasPlannedShipment && <>
                <label>Unidades a enviar <Input type="number" className="w-24" min={1} max={1000}
                  disabled={busy} value={item.quantity} onChange={(event) => {
                    const quantity = event.target.valueAsNumber;
                    if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 1000) return;
                    setItems((current) => current.map((line) => line.id === item.id ? { ...line, quantity } : line));
                    setPrepared(item.id, 0);
                  }} /></label>
                <Button type="button" variant="outline" disabled={busy} onClick={() =>
                  setItems((current) => current.filter((line) => line.id !== item.id))
                }>Quitar del envío</Button>
              </>} />)}
          </div>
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
          {mail && <div>
            <a className="underline" href={mail}>Abrir borrador de correo</a>
            <p className="text-sm">En Outlook, selecciona tienda@paddy.es en el campo De.</p>
          </div>}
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
    {scanAlert && <PreparationScanAlert {...scanAlert} onClose={() => {
      setScanAlert(null);
      requestAnimationFrame(() => barcodeInput.current?.focus());
    }} />}
    {camera && <BarcodeCameraScanner target={camera} onClose={() => setCamera(null)} onScan={(code) => {
      if (camera === 'incident') openReference(code);
      else if (camera === 'product') void scanProduct(code);
      else setTracking(code.trim());
      setCamera(null);
    }} />}
  </main>;
}
