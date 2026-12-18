'use client';

/**
 * DOCUMENTACIÓN PADDYTOOLS
 * Módulo de interfaz responsable de preparar reservas.
 * Consulta esta cabecera y los comentarios de las funciones exportadas antes de modificar el archivo.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { PreparationNavigation, registerCatalogPreparationScan, PreparationProduct, PreparationScanner, PreparationScanAlert } from '@/components/order-preparation/preparation-products';
import { BarcodeCameraScanner } from '@/components/order-preparation/barcode-camera-scanner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { fetchReservations } from '@/lib/dashboard-api';
import type { DashboardMondayRecord as Reservation } from '@/lib/dashboard-types';
import { buildEmailLink, buildWhatsAppLink } from '@/lib/contact-links';
import { buildShippingNote } from '@/lib/delivery-message';
import { foldSearchText } from '@/lib/global-search';
import { beginAutomaticWork, cancelAutomaticWork, completeAutomaticWork, readAutomaticWork } from '@/lib/kpi-auto-timer';
import { printStandaloneLabel } from '@/lib/label-print';
import { canPrepareReservation, reservationBarcodeMatches, reservationLabelDestination, reservationPendingUnits, reservationReference } from '@/lib/reservation-preparation';
import { indexReservationPreparation, searchReservationPreparation } from '@/lib/reservation-preparation-search';
import '../preparar-pedidos/preparar-pedidos.css';

const article = (row: Reservation) => row.articleDescription || row.article || row.code;
const eligible = canPrepareReservation;
const TIMER_KEY = 'preparar-reservas';
const panel = 'grid min-w-0 gap-3 rounded-xl border bg-white p-3';
const emptyGroup: Reservation[] = [];

/** Renderiza la pantalla principal de preparar reservas y coordina sus interacciones. */
export default function PrepareReservationsPage() {
  const [rows, setRows] = useState<Reservation[] | null>(null);
  const [filter, setFilter] = useState('');
  const [sizeFilter, setSizeFilter] = useState('');
  const [scan, setScan] = useState('');
  const [reference, setReference] = useState('');
  const [barcode, setBarcode] = useState('');
  const [scannedUnits, setScannedUnits] = useState<Record<string, number>>({});
  const [checkingBarcode, setCheckingBarcode] = useState(false);
  const [scanAlert, setScanAlert] = useState<{ title: string; message: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const [camera, setCamera] = useState<'qr' | 'tracking' | 'product' | null>(null);
  const [carrier, setCarrier] = useState<'viaxpress' | 'dhl'>('viaxpress');
  const [tracking, setTracking] = useState('');
  const [showMessage, setShowMessage] = useState(false);
  const detail = useRef<HTMLElement>(null);
  const barcodeInput = useRef<HTMLInputElement>(null);
  const scanInFlight = useRef(false);
  const index = useMemo(() => indexReservationPreparation(rows ?? []), [rows]);
  const group = reference ? index.byReference.get(reference) ?? emptyGroup : emptyGroup;
  const pendingItems = useMemo(() => group.filter(eligible), [group]);
  const selection = pendingItems.filter((row) => scannedUnits[row.id] === reservationPendingUnits(row)).map((row) => row.id);
  const query = foldSearchText(filter);
  const searchMatches = useMemo(() => searchReservationPreparation(index, filter), [index, filter]);
  const sizes = useMemo(() => [...new Set([sizeFilter, ...searchMatches.map(({ size }) => size)].filter(Boolean))]
    .sort((left, right) => left.localeCompare(right, 'es', { numeric: true })), [searchMatches, sizeFilter]);
  const { matches, reservationTotal, pickupTotal } = useMemo(() => {
    const matches = sizeFilter ? searchMatches.filter(({ size }) => size === sizeFilter) : searchMatches;
    const references = new Set<string>();
    const pickupReferences = new Set<string>();
    for (const { baseReference, storePickup } of matches) {
      references.add(baseReference);
      if (storePickup) pickupReferences.add(baseReference);
    }
    return { matches, reservationTotal: references.size, pickupTotal: pickupReferences.size };
  }, [searchMatches, sizeFilter]);

  async function load() {
    setLoading(true);
    setNotice('');
    try {
      const [reservations, pending] = await Promise.all([
        fetchReservations(), fetch('/api/reservation-preparation?pendingStore=1', { cache: 'no-store' }),
      ]);
      if (!pending.ok) throw new Error('No se pudieron consultar las reservas preparadas para tienda.');
      const { ids } = await pending.json() as { ids: string[] };
      const queued = new Set(ids);
      setRows(reservations.filter((row) => !queued.has(row.id)));
    }
    catch (error) { setNotice(error instanceof Error ? error.message : 'No se pudo cargar Monday.'); }
    finally { setLoading(false); }
  }

  useEffect(() => { void load(); }, []);
  useEffect(() => {
    if (!reference) return;
    barcodeInput.current?.focus({ preventScroll: true });
    detail.current?.scrollIntoView({ block: 'start' });
  }, [reference]);

  function open(value: string) {
    const key = reservationReference(value);
    const reservationItems = index.byReference.get(key);
    if (!key || !reservationItems) {
      setNotice('No se ha encontrado esa reserva en el listado de Monday.');
      return;
    }
    const context = 'Reserva ' + key;
    if (readAutomaticWork(TIMER_KEY)?.context !== context) cancelAutomaticWork(TIMER_KEY);
    if (reservationItems.some(eligible))
      beginAutomaticWork(TIMER_KEY, 'preparacion_reservas', context);
    setReference(key);
    setScan('');
    setBarcode('');
    setScannedUnits({});
    setScanAlert(null);
    setTracking('');
    setShowMessage(false);
    setNotice('');
  }

  function setPrepared(id: string, count: number) {
    setScannedUnits((current) => ({ ...current, [id]: count }));
  }

  async function scanProduct(value: string) {
    if (!value.trim() || scanInFlight.current || saving || scanAlert) return;
    scanInFlight.current = true;
    setCheckingBarcode(true);
    setBarcode('');
    try {
      const result = await registerCatalogPreparationScan(
        '/api/reservation-preparation', value, pendingItems, reservationBarcodeMatches,
        (item) => reservationPendingUnits(item) - (scannedUnits[item.id] ?? 0),
        'La prenda o la talla no coincide con esta reserva.',
      );
      if ('item' in result) setPrepared(result.item.id, (scannedUnits[result.item.id] ?? 0) + 1);
      else setScanAlert(result);
    } finally {
      scanInFlight.current = false;
      setCheckingBarcode(false);
      requestAnimationFrame(() => barcodeInput.current?.focus());
    }
  }

  async function finish() {
    if (saving || scanInFlight.current || !selection.length) return;
    setSaving(true);
    setNotice('');
    beginAutomaticWork(TIMER_KEY, 'preparacion_reservas', 'Reserva ' + reference);
    try {
      const response = await fetch('/api/reservation-preparation', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ reference, ids: selection, quantities: scannedUnits }),
      });
      const data = await response.json() as {
        error?: string; updatedIds: string[]; queuedIds?: string[]; failedIds: string[]; status: string;
      };
      if (!response.ok) throw new Error(data.error || 'No se pudo actualizar Monday.');
      const queued = new Set(data.queuedIds ?? []);
      setRows((current) => current?.filter((row) => !queued.has(row.id)).map((row) =>
        data.updatedIds.includes(row.id) ? { ...row, status: data.status } : row,
      ) ?? null);
      setScannedUnits((current) => Object.fromEntries(
        Object.entries(current).filter(([id]) => !data.updatedIds.includes(id) && !queued.has(id)),
      ));
      let timingWarning = '';
      const completed = group.filter((row) => (data.updatedIds.includes(row.id) || queued.has(row.id)) && eligible(row));
      if (completed.length) {
        try {
          await completeAutomaticWork(TIMER_KEY, {
            orders: 1,
            products: completed.reduce((sum, row) => sum + (reservationPendingUnits(row) || 0), 0),
          });
        } catch {
          cancelAutomaticWork(TIMER_KEY);
          timingWarning = ' No se pudo registrar el tiempo en KPIs.';
        }
        if (data.failedIds.length)
          beginAutomaticWork(TIMER_KEY, 'preparacion_reservas', 'Reserva ' + reference);
      }
      const updatedCount = data.updatedIds.length + queued.size;
      setNotice((data.failedIds.length
        ? `Actualizadas en Monday: ${updatedCount}. Pendientes de reintentar: ${data.failedIds.length}.`
        : `Prendas actualizadas en Monday: ${updatedCount}.`) + (queued.size ? ` Preparadas para recoger en tienda: ${queued.size}.` : '') + timingWarning);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'No se pudo preparar la reserva.');
    } finally {
      setSaving(false);
    }
  }

  const emails = [...new Set(group.map((row) => row.customerEmail).filter(Boolean))];
  const phones = [...new Set(group.map((row) => row.phone).filter(Boolean))];
  const message = tracking.trim() ? buildShippingNote(carrier, tracking) : '';
  const email = message && emails.length === 1 ? buildEmailLink(emails[0], `Envío de la reserva ${reference}`, message) : null;
  const whatsapp = message && phones.length === 1 ? buildWhatsAppLink(phones[0], message) : null;

  return (
    <main className="order-preparation-page">
      <header className="order-preparation-topbar">
        <a href="/">← PaddyTools</a>
        <strong>Preparar reservas</strong>
      </header>
      <div className="order-preparation-shell grid gap-3">
        <PreparationNavigation current="reservas" />
        <section className={panel}>
          <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(9rem,12rem)]">
            <label className="grid gap-1">Código de artículo o número de reserva
              <Input value={filter} disabled={loading || saving} onChange={(e) => {
                setFilter(e.target.value);
                setSizeFilter('');
              }} />
            </label>
            <label className="grid gap-1">Talla
              <select className="h-8 min-w-0 rounded-lg border bg-white px-2 text-sm disabled:opacity-50"
                value={sizeFilter} disabled={loading || saving || !sizes.length}
                onChange={(e) => setSizeFilter(e.target.value)}>
                <option value="">Todas las tallas</option>
                {sizes.map((size) => <option key={size} value={size}>{size}</option>)}
              </select>
            </label>
          </div>
          {!loading && rows && query && <p role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <strong>{reservationTotal} {reservationTotal === 1 ? 'reserva pendiente' : 'reservas pendientes'}</strong>
            <span>Recogidas en tienda: {pickupTotal}</span>
          </p>}
          <form className="grid gap-2 sm:grid-cols-[1fr_auto_auto]" onSubmit={(e) => { e.preventDefault(); open(scan); }}>
            <Input aria-label="Número de reserva" placeholder="Escanea el QR o escribe el número" value={scan}
              disabled={loading || saving || checkingBarcode} onChange={(e) => setScan(e.target.value)} />
            <Button type="submit" disabled={loading || saving || checkingBarcode || !scan.trim()}>Abrir reserva</Button>
            <Button type="button" variant="outline" disabled={loading || saving || checkingBarcode} onClick={() => setCamera('qr')}>Escanear QR</Button>
          </form>
          <Button type="button" variant="outline" disabled={loading || saving || checkingBarcode} onClick={() => void load()}>
            {loading ? 'Cargando reservas…' : 'Actualizar listado'}
          </Button>
        </section>
        {notice && <p role="status" className="rounded-lg bg-white p-3">{notice}</p>}
        {group.length > 0 && <section ref={detail} className={panel}>
          <h1 className="text-lg font-bold">Reserva {reference} · {group[0].customer}</h1>
          {pendingItems.length ? <>
            <PreparationScanner inputRef={barcodeInput} value={barcode} onChange={setBarcode}
              onScan={(code) => void scanProduct(code)} onCamera={() => setCamera('product')}
              disabled={saving || checkingBarcode || Boolean(scanAlert)} />
            <p>Para finalizar una línea, marca todas sus unidades. Las demás siguen pendientes en Monday.</p>
            <div className="preparation-product-list">
              {pendingItems.map((row) => <PreparationProduct key={row.id} name={article(row)} code={row.code}
                size={row.size} quantity={reservationPendingUnits(row)} prepared={scannedUnits[row.id] ?? 0}
                disabled={saving || checkingBarcode || Boolean(scanAlert)}
                onChange={(count) => setPrepared(row.id, count)} />)}
            </div>
          </> : <p>No quedan prendas pendientes para preparar en esta reserva.</p>}
          <Button type="button" disabled={saving || checkingBarcode || !selection.length} onClick={() => void finish()}>
            {saving ? 'Actualizando Monday…' : `Finalizar selección (${selection.length})`}
          </Button>
          <Button type="button" variant="outline" className="min-h-11 whitespace-normal" disabled={saving} onClick={() => setShowMessage(!showMessage)}>
            {showMessage ? 'Ocultar aviso' : 'Preparar aviso de envío a domicilio'}
          </Button>
          {showMessage && <div className="grid gap-2">
            <label className="grid gap-1">Transportista
              <select className="rounded border p-2" value={carrier} onChange={(e) => setCarrier(e.target.value === 'dhl' ? 'dhl' : 'viaxpress')}>
                <option value="viaxpress">ViaXpress</option><option value="dhl">DHL</option>
              </select>
            </label>
            <label className="grid gap-1">Número de seguimiento
              <Input value={tracking} onChange={(e) => setTracking(e.target.value)} />
            </label>
            <Button type="button" variant="outline" onClick={() => setCamera('tracking')}>Escanear etiqueta de envío</Button>
            {message && <p className="whitespace-pre-line break-words rounded border p-3">{message}</p>}
            {email && <a className="break-all underline" href={email}>Abrir correo a {emails[0]}</a>}
            {whatsapp && <a className="underline" href={whatsapp} target="_blank" rel="noopener noreferrer">Abrir WhatsApp a {phones[0]}</a>}
            {message && !email && !whatsapp && <p>No hay un contacto único y válido para este aviso.</p>}
          </div>}
        </section>}
        {matches.length > 0 && <section aria-label="Resultados de búsqueda" className="grid gap-2">
          {matches.map(({ row, storePickup }) => (
            <article key={row.id} className={panel + ' sm:grid-cols-[1fr_auto_auto]'}>
              <div className="min-w-0 break-words"><b>{row.reference} · {article(row)}</b><br />
                {row.customer} · {row.code} · Talla {row.size || '—'}
                {storePickup && <Badge className="ml-2">Recogida en tienda</Badge>}
              </div>
              <Button type="button" variant="outline" disabled={saving || checkingBarcode} onClick={() => open(row.reference)}>Abrir</Button>
              <Button type="button" variant="outline" disabled={saving} onClick={() => {
                void printStandaloneLabel([
                  `RESERVA ${row.reference}`, `NOMBRE: ${row.customer}`,
                  `ARTÍCULO: ${article(row)} · ${row.size}`, reservationLabelDestination(row),
                ], row.reference, 'ESCANEAR RESERVA').catch(() => setNotice('No se pudo abrir la etiqueta.'));
              }}>Imprimir etiqueta</Button>
            </article>
          ))}
        </section>}
      </div>
      {scanAlert && <PreparationScanAlert {...scanAlert} onClose={() => {
      setScanAlert(null);
      requestAnimationFrame(() => barcodeInput.current?.focus());
    }} />}
    {camera && <BarcodeCameraScanner target={camera === 'tracking' ? 'shipment' : camera === 'qr' ? 'reservation' : 'product'} onClose={() => setCamera(null)} onScan={(code) => {
        if (camera === 'qr') open(code);
        else if (camera === 'product') void scanProduct(code);
        else setTracking(code.trim());
        setCamera(null);
      }} />}
    </main>
  );
}
