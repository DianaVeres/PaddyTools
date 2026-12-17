import { env } from 'cloudflare:workers';
import { searchKey } from '@/lib/global-search';
import { lookupMondayRecords } from '@/lib/monday-lookup';
import { restoreMondayReservationToPrepare } from '@/lib/monday-reservation-delivery';
import { canPrepareReservation, isStorePickupReservation, reservationReference } from '@/lib/reservation-preparation';

const undoLeaseMs = 5 * 60 * 1000;

export async function undoStoreReservationPreparation(id: string, token: string) {
  const db = env.DB;
  const pickup = await db.prepare(`SELECT reference FROM store_pickup_queue
    WHERE id = ? AND kind = 'reserva' AND collected_at IS NULL AND source <> 'undone'`)
    .bind(id).first<{ reference: string }>();
  if (!pickup) return null;

  const now = Date.now();
  const lock = `undoing:${now}:${crypto.randomUUID()}`;
  const { results: claimed } = await db.prepare(`UPDATE store_pickup_queue AS q SET source = ?
    WHERE q.kind = 'reserva' AND q.reference = ? AND q.collected_at IS NULL AND (
      q.source IN ('preparation', 'undo-pending') OR q.source LIKE 'undoing:%' OR (
        q.source = 'monday-pod' AND EXISTS (
          SELECT 1 FROM prepared_dispatch_history h WHERE h.id = q.id AND h.treatment = 'dispatch-store'
        )
      )
    ) AND NOT EXISTS (
      SELECT 1 FROM store_pickup_queue active WHERE active.kind = 'reserva' AND active.reference = q.reference
        AND active.collected_at IS NULL AND active.source LIKE 'undoing:%'
        AND CAST(substr(active.source, 9) AS INTEGER) > ? AND active.source <> ?
    ) AND NOT EXISTS (
      SELECT 1 FROM store_pickup_queue signed JOIN order_notes receipt ON receipt.id = 'RECOGIDA-TIENDA-' || signed.id
      WHERE signed.kind = 'reserva' AND signed.reference = q.reference AND signed.collected_at IS NULL
        AND receipt.pickup_signature IS NOT NULL
    ) RETURNING id`).bind(lock, pickup.reference, now - undoLeaseMs, lock).all<{ id: string }>();
  if (!claimed.length) return null;

  try {
    const records = new Map((await lookupMondayRecords(pickup.reference, token))
      .filter((row) => row.kind === 'reserva' && reservationReference(row.reference) === reservationReference(pickup.reference))
      .map((row) => ['reserva:' + row.id, row]));
    const reservations = claimed.map(({ id: itemId }) => {
      const row = records.get(itemId);
      if (!row || !isStorePickupReservation(row.observations) || searchKey(row.podDelivered) === 'OK' || !canPrepareReservation(row))
        throw new Error('Alguna prenda ya no está pendiente de preparación en Monday.');
      return row;
    });
    for (const row of reservations) await restoreMondayReservationToPrepare(row, token);

    const [, result] = await db.batch([
      db.prepare(`UPDATE prepared_dispatch_history SET treatment = 'dispatch-undone'
        WHERE treatment = 'dispatch-store' AND id IN (SELECT id FROM store_pickup_queue WHERE source = ?)`)
        .bind(lock),
      db.prepare("UPDATE store_pickup_queue SET source = 'undone' WHERE source = ?").bind(lock),
    ]);
    if (result.meta.changes !== claimed.length) throw new Error('No se pudo confirmar la operación en PaddyTools.');
    return pickup.reference;
  } catch (error) {
    await db.prepare("UPDATE store_pickup_queue SET source = 'undo-pending' WHERE source = ?").bind(lock).run();
    throw error;
  }
}
