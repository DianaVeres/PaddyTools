import type { IncidentRecord } from './incident-record.ts';
import { incidentPreparationItems } from './incident-preparation.ts';
import { reservationBarcodeMatches } from './reservation-preparation.ts';
import { searchKey, linkedWooOrderReference, normalizeReferenceInput } from './global-search.ts';

export function returnSearchTerm(value: string) {
  let reference = value.trim();
  if (/^https?:\/\//i.test(reference)) {
    let url: URL;
    try { url = new URL(reference); } catch { return ''; }
    reference = url.searchParams.get('order') || url.searchParams.get('order_id') ||
      url.searchParams.get('post') || url.searchParams.get('number') || url.searchParams.get('reference') ||
      url.pathname.match(/(?:orders|pedido|view-order)\/([\w-]+)\/?$/i)?.[1] || '';
  }
  return reference.replace(/^pedido\s*:\s*|^pedido\s+(?=[#\d]|[IR]?PA\d)/i, '').trim();
}

export function returnOrderReference(value: string) {
  const reference = linkedWooOrderReference(returnSearchTerm(value));
  return /^(?:PA)?\d{1,15}$/.test(reference) ? reference : '';
}

export function isExactReturnReference(value: string) {
  return /^(?:[IR]?PA\d+|[IR]\d+|IR\d+|I?INT-[\w-]+|\d+)$/i.test(normalizeReferenceInput(value));
}

export function returnReceivedNote(kind: 'return' | 'incident', name: string, size: string, date: Date, quantity = 1) {
  const day = new Intl.DateTimeFormat('es-ES', {
    timeZone: 'Europe/Madrid', day: '2-digit', month: '2-digit', year: 'numeric',
  }).format(date);
  return `${kind === 'incident' ? 'Incidencia' : 'Devolución'} de ${name} Talla ${size} recibida el ${day} (${quantity} ${quantity === 1 ? 'unidad' : 'unidades'})`;
}

type ReturnItem = { id: number; name: string; sku: string; size: string };

export function returnIncidentItemIds(items: ReturnItem[], incidents: IncidentRecord[]) {
  const garments = incidents.flatMap((incident) => [
    ...incidentPreparationItems(incident.shipmentItems ?? []),
    ...incident.pickupDetails.split('\n').flatMap((line) => {
      const match = line.match(/^- (.*?) \| Talla: (.*?) \| Unidades: \d+$/);
      return match ? [{ name: match[1], code: '', size: match[2] }] : [];
    }),
    // Incidencias creadas desde devoluciones guardan solo la prenda recibida.
    ...(incident.id.startsWith('INC-RECEPCION-') || items.length === 1
      ? incidentPreparationItems(incident.products) : []),
  ]);
  const size = (value: string) => searchKey(value.replace(/^\s*(?:talla\s+|t\.\s*)/i, ''));
  const name = (value: string) => searchKey(value.split(/\s+-\s+|,/)[0]);
  return items.filter((item) => garments.some((garment) => {
    if (garment.code && item.sku) {
      const code = garment.code.trim().replace(/^\d+\/(?=\d+[a-z]*$)/i, '');
      return reservationBarcodeMatches({ code, size: garment.size }, { article: item.sku, size: item.size });
    }
    const garmentName = searchKey(garment.name);
    return Boolean(garmentName && size(garment.size) && size(garment.size) === size(item.size) &&
      (garmentName === searchKey(item.name) || garmentName === name(item.name)));
  })).map((item) => item.id);
}
