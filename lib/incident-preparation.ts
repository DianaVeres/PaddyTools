import type { IncidentRecord } from './incident-record';

export function needsIncidentShipment(incident: Pick<IncidentRecord, 'shippingRequired' | 'sent'>) {
  return incident.shippingRequired && !incident.sent;
}

export type IncidentShipmentItem = { id: number; name: string; code: string; size: string; quantity: number };

export function incidentPreparationItems(products: unknown[]): IncidentShipmentItem[] {
  return products.flatMap((product, index) => {
    if (!product || typeof product !== 'object') return [];
    const row = product as Record<string, unknown>;
    const text = (value: unknown) => typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
    const name = text(row.name);
    const code = text(row.sku || row.code);
    if (!name && !code) return [];
    const quantity = Number(row.quantity);
    return [{
      id: index, name: name || code, code,
      size: text(row.size) || (code.includes('/') ? code.split('/').at(-1) || '' : text(row.variation)),
      quantity: Number.isSafeInteger(quantity) && quantity > 0 ? quantity : 1,
    }];
  });
}
