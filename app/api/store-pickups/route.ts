import { env } from 'cloudflare:workers';
import { eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { getDb } from '@/db';
import { orderNotes, orderPreparationCompletions } from '@/db/schema';
import { getSessionUser } from '@/lib/auth';
import { linkedWooOrderReference } from '@/lib/global-search';
import { findIncidents } from '@/lib/incident-query';
import { updateIncidentStatus } from '@/lib/incident-actions';
import { lookupMondayRecords } from '@/lib/monday-lookup';
import { allMondayBoardItems } from '@/lib/monday-client';
import { MONDAY_BOARDS } from '@/lib/monday-config';
import { normalizeMondayItem } from '@/lib/monday-mapping';
import { isStorePickupReservation, reservationReference } from '@/lib/reservation-preparation';
import { mondayReservationDelivery } from '@/lib/monday-reservation-delivery';
import { sessionActor } from '@/lib/session-operator';
import { externalPickupVersion, isPickupSignature, storePickupDate } from '@/lib/store-pickup';
import { listPendingStorePickups, queueStorePickup, storePickupPermissions, type PendingStorePickup } from '@/lib/store-pickup-queue';
import { loadPreparationStatuses, loadStorePickupOrders } from '@/lib/woo-order-preparation';

const error = (message: string, status: number) => NextResponse.json({ error: message }, { status });

export async function GET(request: Request) {
  const user = await getSessionUser(request);
  if (!user || !Object.values(storePickupPermissions).some((permission) => user.permissions.includes(permission)))
    return error('Sin permiso para gestionar recogidas de tienda.', user ? 403 : 401);
  try {
    const warnings: string[] = [];
    const deliveredIds = new Set<string>();
    const pendingPodIds = new Set<string>();
    let mondayAvailable = false;
    if (user.permissions.includes('reservas')) {
      try {
        const token = (env as unknown as Record<string, string>).MONDAY_API_TOKEN;
        if (!token) throw new Error('Monday no está configurado.');
        const board = MONDAY_BOARDS[0];
        const entries = (await allMondayBoardItems(board.id, token))
          .map((item) => normalizeMondayItem(item, board))
          .filter((row) => isStorePickupReservation(row.observations));
        const pickups = entries.filter((row) => row.podDelivered.toUpperCase() === 'KO');
        for (const row of pickups) pendingPodIds.add('reserva:' + row.id);
        for (const row of entries) if (row.podDelivered.toUpperCase() === 'OK') deliveredIds.add('reserva:' + row.id);
        for (let offset = 0; offset < pickups.length; offset += 50) {
          await env.DB.batch(pickups.slice(offset, offset + 50).map((row) => queueStorePickup({
            id: 'reserva:' + row.id, kind: 'reserva', reference: reservationReference(row.reference),
            customer: row.customer, source: 'monday-pod',
            details: [row.article || row.code, row.size, (Number(row.pending) > 0 ? row.pending : row.units) + ' uds.'].filter(Boolean).join(' · '),
          })));
        }
        mondayAvailable = true;
      } catch {
        warnings.push('No se pudo consultar POD ENTREGADO en Monday. Se muestran las recogidas ya registradas.');
      }
    }
    const groups = new Map<string, { id: string; kind: 'reserva' | 'incidencia'; orderNumber: string; customerName: string; details: string[] }>();
    for (const row of await listPendingStorePickups()) {
      if (!user.permissions.includes(storePickupPermissions[row.kind]) || deliveredIds.has(row.id) ||
          (mondayAvailable && row.source === 'monday-pod' && !pendingPodIds.has(row.id))) continue;
      const key = row.kind === 'reserva' ? row.kind + ':' + row.reference : row.id;
      const group = groups.get(key) ?? { id: row.id, kind: row.kind, orderNumber: row.reference, customerName: row.customer, details: [] };
      if (row.details) group.details.push(row.details);
      groups.set(key, group);
    }
    const rows: unknown[] = [...groups.values()];
    if (user.permissions.includes('pedidos')) {
      try {
        const config = env as unknown as Record<string, string>;
        const orders = await loadStorePickupOrders(config, await loadPreparationStatuses(config));
        const completions = await getDb().select({
          id: orderPreparationCompletions.orderId, completedAt: orderPreparationCompletions.completedAt,
        }).from(orderPreparationCompletions);
        const versions = new Map(completions.map((row) => [row.id, row.completedAt]));
        rows.push(...orders.map((order) => ({
          id: String(order.id), kind: 'pedido', orderId: order.id, orderNumber: order.number, customerName: order.customer,
          completedAt: versions.get(order.id) ?? externalPickupVersion(order.dateCreated),
          details: order.items.map((item) => `${item.name} · ${item.quantity} uds.`),
        })));
      } catch {
        warnings.push('No se pudieron cargar los pedidos de WooCommerce. Las demás recogidas siguen disponibles.');
      }
    }
    return NextResponse.json({ rows, warning: warnings.join(' ') });
  } catch {
    return error('No se pudo cargar el registro de recogidas.', 502);
  }
}

export async function POST(request: Request) {
  const user = await getSessionUser(request);
  if (!user) return error('Debes iniciar sesión.', 401);
  const body = await request.json().catch(() => null) as { id?: unknown; sameCustomer?: unknown; recipient?: unknown; signature?: unknown } | null;
  if (typeof body?.id !== 'string' || body.id.length > 200)
    return error('La referencia de recogida no es válida.', 400);
  const sqlDb = env.DB;
  try {
    const row = await sqlDb.prepare('SELECT * FROM store_pickup_queue WHERE id = ?').bind(body.id).first<PendingStorePickup>();
    if (!row) return error('No se encontró la recogida de tienda.', 404);
    if (!user.permissions.includes(storePickupPermissions[row.kind]))
      return error('Sin permiso para registrar esta recogida.', 403);
    const group = row.kind === 'reserva' && !row.collected_at
      ? (await sqlDb.prepare("SELECT * FROM store_pickup_queue WHERE kind = 'reserva' AND reference = ? AND collected_at IS NULL ORDER BY id")
          .bind(row.reference).all<PendingStorePickup>()).results
      : [row];
    const noteId = 'RECOGIDA-TIENDA-' + row.id;
    const db = getDb();
    const getReceipt = () => db.select({ content: orderNotes.content, pickup_signature: orderNotes.pickupSignature })
      .from(orderNotes).where(eq(orderNotes.id, noteId)).limit(1);
    let [receipt] = await getReceipt();
    if (!receipt?.pickup_signature) {
      if (row.collected_at) return error('La recogida ya se archivó.', 409);
      const recipient = body.sameCustomer === true ? row.customer :
        typeof body.recipient === 'string' ? body.recipient.trim().replace(/\s+/g, ' ') : '';
      if (!recipient || recipient.length > 160 || !isPickupSignature(body.signature))
        return error('Indica quién recoge y añade su firma.', 400);
      const now = new Date();
      const actor = sessionActor(user);
      const reference = row.kind === 'incidencia' ? linkedWooOrderReference(row.reference) : row.reference;
      await db.insert(orderNotes).values({
        id: noteId, orderNumber: reference, kind: 'nota',
        content: `Recogida en tienda el ${storePickupDate(now)}. ${row.kind === 'reserva' ? 'Reserva' : 'Incidencia'} ${row.reference}. Cliente: ${row.customer || 'Sin nombre'}. Recogido por: ${recipient}.`,
        pickupSignature: JSON.stringify(body.signature),
        authorEmail: actor.email, authorName: actor.displayName, createdAt: now,
      }).onConflictDoNothing();
      [receipt] = await getReceipt();
    }
    if (!receipt?.pickup_signature) return error('No se pudo guardar la firma.', 502);
    if (!row.collected_at) {
      if (row.kind === 'reserva') {
        const token = (env as unknown as Record<string, string>).MONDAY_API_TOKEN;
        if (!token) throw new Error('Monday no está configurado.');
        const delivery = await mondayReservationDelivery(token);
        const reservations = await lookupMondayRecords(row.reference, token);
        const byId = new Map(reservations.filter((item) => item.kind === 'reserva' &&
          reservationReference(item.reference) === reservationReference(row.reference)).map((item) => [item.id, item]));
        for (const item of group) {
          const reservation = byId.get(item.id.slice('reserva:'.length));
          if (!reservation) throw new Error('No se encontró la reserva en Monday.');
          if (!isStorePickupReservation(reservation.observations) ||
              (item.source === 'monday-pod' && !['OK', 'KO'].includes(reservation.podDelivered.toUpperCase())))
            throw new Error('La reserva ya no está marcada para recoger en tienda.');
          if (reservation.podDelivered.toUpperCase() !== 'OK') await delivery.deliver(reservation, true);
        }
      } else {
        const id = row.id.slice('incidencia:'.length);
        const { incident } = await findIncidents(id, '');
        if (!incident || (!incident.sent && !await updateIncidentStatus({ id, sent: true }, user)))
          throw new Error('No se pudo actualizar la incidencia.');
      }
      await sqlDb.batch(group.map((item) => sqlDb.prepare(
        'UPDATE store_pickup_queue SET collected_at = coalesce(collected_at, ?) WHERE id = ?',
      ).bind(Date.now(), item.id)));
    }
    return NextResponse.json({ receipt });
  } catch {
    return error('No se pudo finalizar la recogida. Si la firma se guardó, se conservará al reintentar.', 502);
  }
}
