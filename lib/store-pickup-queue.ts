import { env } from 'cloudflare:workers';
import type { AppPermission } from '@/lib/module-permissions';

export type StorePickupKind = 'pedido' | 'reserva' | 'incidencia';
export const storePickupPermissions = { pedido: 'pedidos', reserva: 'reservas', incidencia: 'incidencias' } as const satisfies Record<StorePickupKind, AppPermission>;

export type PendingStorePickup = {
  id: string;
  kind: 'reserva' | 'incidencia';
  reference: string;
  customer: string;
  details: string;
  created_at: number;
  collected_at: number | null;
  source: string;
};

export const isStorePickupUndoInProgress = (source: string) =>
  source === 'undo-pending' || source.startsWith('undoing:');

export function queueStorePickup(entry: Omit<PendingStorePickup, 'created_at' | 'collected_at' | 'source'> & { source?: 'monday-pod' | 'incident-form' }) {
  return env.DB.prepare(`INSERT INTO store_pickup_queue (id, kind, reference, customer, details, created_at, source)
    VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET reference = excluded.reference,
      customer = excluded.customer, details = excluded.details, source = excluded.source,
      created_at = CASE WHEN store_pickup_queue.source = 'undone' THEN excluded.created_at ELSE store_pickup_queue.created_at END
    WHERE store_pickup_queue.collected_at IS NULL AND (
      (store_pickup_queue.source = 'incident-form' AND excluded.source = 'incident-form') OR
      (store_pickup_queue.source = 'undone' AND excluded.source = 'preparation')
    )`)
    .bind(entry.id, entry.kind, entry.reference, entry.customer, entry.details, Date.now(), entry.source ?? 'preparation');
}

export async function listPendingStorePickups() {
  const { results } = await env.DB.prepare(
    "SELECT * FROM store_pickup_queue WHERE collected_at IS NULL AND source <> 'undone' ORDER BY created_at DESC, id",
  ).all<PendingStorePickup>();
  return results;
}

export async function hasPendingStorePickup(id: string) {
  return Boolean(await env.DB.prepare(
    "SELECT 1 FROM store_pickup_queue WHERE id = ? AND collected_at IS NULL AND source <> 'undone'",
  ).bind(id).first());
}
