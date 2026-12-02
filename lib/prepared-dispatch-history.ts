import { env } from 'cloudflare:workers';

const localDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Madrid' });

export function recordPreparedDispatch(entry: {
  id: string;
  kind: 'reserva' | 'incidencia';
  reference: string;
  customer: string;
  units: number;
  preparedBy: string;
  pickupId?: string;
  treatment: 'dispatch-sent' | 'dispatch-store';
}) {
  const now = new Date();
  return env.DB.prepare(`
    INSERT INTO prepared_dispatch_history
      (id, kind, reference, customer, units, prepared_by, prepared_at, prepared_date, treatment, pickup_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO NOTHING
  `).bind(entry.id, entry.kind, entry.reference, entry.customer, entry.units,
    entry.preparedBy, now.getTime(), localDate.format(now), entry.treatment, entry.pickupId ?? null);
}
