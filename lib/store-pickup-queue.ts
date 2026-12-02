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
};

export function queueStorePickup(entry: Omit<PendingStorePickup, 'created_at' | 'collected_at'>) {
  return env.DB.prepare(`INSERT INTO store_pickup_queue (id, kind, reference, customer, details, created_at)
    VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING`)
    .bind(entry.id, entry.kind, entry.reference, entry.customer, entry.details, Date.now());
}

export async function listPendingStorePickups() {
  const { results } = await env.DB.prepare(
    'SELECT * FROM store_pickup_queue WHERE collected_at IS NULL ORDER BY created_at DESC, id',
  ).all<PendingStorePickup>();
  return results;
}
