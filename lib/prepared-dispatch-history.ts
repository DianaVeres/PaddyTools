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
    ON CONFLICT(id) DO UPDATE SET reference = excluded.reference, customer = excluded.customer,
      units = excluded.units, prepared_by = excluded.prepared_by, prepared_at = excluded.prepared_at,
      prepared_date = excluded.prepared_date, treatment = excluded.treatment, pickup_id = excluded.pickup_id
    WHERE prepared_dispatch_history.treatment = 'dispatch-undone'
  `).bind(entry.id, entry.kind, entry.reference, entry.customer, entry.units,
    entry.preparedBy, now.getTime(), localDate.format(now), entry.treatment, entry.pickupId ?? null);
}
