import { foldSearchText, searchKey } from './global-search.ts';

export const STORE_PICKUP_PREPARED_STATUS = 'PREPARADA PARA RECOGER';

export function reservationSizeLabel(value: string) {
  return value.trim().replace(/^(?:talla\s+|t\.\s*|t\s*(?=\d))/i, '').toUpperCase();
}

export function reservationBarcodeMatches(
  row: { code: string; size: string },
  product: { article: string; size: string },
) {
  const article = (value: string) => foldSearchText(value.trim().replace(/^\d+\/(?=\d+[a-z]*\/)/i, '').split('/')[0]);
  const size = (value: string) => foldSearchText(reservationSizeLabel(value));
  return Boolean(row.code && row.size && product.article && product.size &&
    article(row.code) === article(product.article) && size(row.size) === size(product.size));
}

export function reservationReference(value: string) {
  return value.trim().replace(/^#/, '').replace(/\s+/g, '').toUpperCase();
}

export function isDeliveredReservation(status: string) {
  return /^(?:RESERVA )?(?:ENTREGADA|ENTREGADO)(?: (?:ENVIADA|ENVIADO))?$/.test(searchKey(status));
}

type ReservationUnits = { units: string; sentUnits?: string; pending: string; status: string };

export function canPrepareReservation(row: ReservationUnits) {
  const pending = reservationPendingUnits(row);
  return !isDeliveredReservation(row.status)
    && !/ANULAD|CANCELAD|BLOQUEAD/.test(searchKey(row.status))
    && Number.isSafeInteger(pending) && pending > 0;
}

export function isStorePickupReservation(value: string) {
  const observations = searchKey(value);
  return /\b(?:RECOGIDA|RECOGER|ENTREGA) (?:(?:EN|EN LA) )?TIENDA\b/.test(observations)
    && !/\b(?:COLEGIO|DOMICILIO)\b/.test(observations);
}

export function reservationLabelDestination(
  record: { kind: 'reserva' | 'prenda'; observations: string; school: string },
  schoolFallback = '',
) {
  return record.kind === 'reserva' && isStorePickupReservation(record.observations)
    ? 'RECOGIDA EN TIENDA'
    : `COLEGIO: ${record.school || schoolFallback}`;
}

export function deliveredReservationLabel(labels: string[]) {
  return labels.find((label) => searchKey(label) === 'ENTREGADO ENVIADO')
    ?? labels.find((label) => searchKey(label) === 'RESERVA ENTREGADA ENVIADA');
}

export function reservationPendingUnits(row: ReservationUnits) {
  const sent = Number(row.sentUnits ?? 0);
  const pending = Number(row.pending);
  if (!row.pending.trim()) return Number(row.units) - sent;
  // El formulario antiguo guardaba cero pendientes al crear una reserva libre.
  if (pending === 0 && sent === 0 && ['', 'PARA PREPARAR', STORE_PICKUP_PREPARED_STATUS].includes(searchKey(row.status)))
    return Number(row.units);
  return pending;
}
