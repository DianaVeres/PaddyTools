/**
 * DOCUMENTACIÓN PADDYTOOLS
 * Ruta API responsable de api / store pickups.
 * Consulta esta cabecera y los comentarios de las funciones exportadas antes de modificar el archivo.
 */
import { env } from 'cloudflare:workers';
import { eq, sql } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { getDb } from '@/db';
import { orderNotes, orderPreparationCompletions } from '@/db/schema';
import { getSessionUser } from '@/lib/auth';
import { linkedWooOrderReference, searchKey } from '@/lib/global-search';
import { findIncidents } from '@/lib/incident-query';
import { updateIncidentStatus } from '@/lib/incident-actions';
import { lookupMondayRecords } from '@/lib/monday-lookup';
import { allMondayBoardItems } from '@/lib/monday-client';
import { MONDAY_BOARDS } from '@/lib/monday-config';
import { normalizeMondayItem } from '@/lib/monday-mapping';
import { canPrepareReservation, isStorePickupReservation, reservationReference, STORE_PICKUP_PREPARED_STATUS } from '@/lib/reservation-preparation';
import { markMondayReservationPrepared, mondayReservationDelivery } from '@/lib/monday-reservation-delivery';
import { sessionActor } from '@/lib/session-operator';
import { externalPickupVersion, isPickupSignature, storePickupDate } from '@/lib/store-pickup';
import { isStorePickupUndoInProgress, listPendingStorePickups, queueStorePickup, storePickupPermissions, type PendingStorePickup } from '@/lib/store-pickup-queue';
import { undoStoreReservationPreparation } from '@/lib/store-pickup-undo';
import { loadPreparationStatuses, loadStorePickupOrders } from '@/lib/woo-order-preparation';

const error = (message: string, status: number) => NextResponse.json({ error: message }, { status });
const needsPreparedStatus = (row: Parameters<typeof canPrepareReservation>[0] & { podDelivered: string }) =>
  searchKey(row.podDelivered) !== 'OK' && searchKey(row.status) !== STORE_PICKUP_PREPARED_STATUS && canPrepareReservation(row);

async function loadWooPickups() {
  const config = env as unknown as Record<string, string>;
  const orders = await loadStorePickupOrders(config, await loadPreparationStatuses(config));
  if (!orders.length) return [];

  const orderIds = JSON.stringify(orders.map((order) => order.id));
  const completions = await getDb().select({
    id: orderPreparationCompletions.orderId, completedAt: orderPreparationCompletions.completedAt,
  }).from(orderPreparationCompletions)
    .where(sql`${orderPreparationCompletions.orderId} IN (SELECT value FROM json_each(${orderIds}))`);
  const versions = new Map(completions.map((row) => [row.id, row.completedAt]));
  return orders.map((order) => ({
    id: String(order.id), kind: 'pedido', orderId: order.id, orderNumber: order.number, customerName: order.customer,
    completedAt: versions.get(order.id) ?? externalPickupVersion(order.dateCreated),
    details: order.items.map((item) => `${item.name} · ${item.quantity} uds.`),
  }));
}

/** Consulta y devuelve datos de api / store pickups tras validar la solicitud y los permisos. */
export async function GET(request: Request) {
  const user = await getSessionUser(request);
  if (!user || !Object.values(storePickupPermissions).some((permission) => user.permissions.includes(permission)))
    return error('Sin permiso para gestionar recogidas de tienda.', user ? 403 : 401);
  try {
    const wooPickups = user.permissions.includes('pedidos')
      ? loadWooPickups().catch(() => null)
      : Promise.resolve([]);
    const warnings: string[] = [];
    const deliveredIds = new Set<string>();
    const pendingPodIds = new Set<string>();
    const unsyncedIds = new Set<string>();
    const preparedPodIds = new Set<string>();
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
        for (const row of entries) if (needsPreparedStatus(row)) unsyncedIds.add('reserva:' + row.id);
        const { results: prepared } = await env.DB.prepare(`SELECT q.id FROM store_pickup_queue q
          JOIN prepared_dispatch_history h ON h.id = q.id
          WHERE q.kind = 'reserva' AND q.source = 'monday-pod' AND q.collected_at IS NULL AND h.treatment = 'dispatch-store'`)
          .all<{ id: string }>();
        for (const { id } of prepared) preparedPodIds.add(id);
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
    const groups = new Map<string, { id: string; kind: 'reserva' | 'incidencia'; orderNumber: string; customerName: string;
      details: string[]; needsMondaySync: boolean; canUndoPreparation: boolean; undoPending: boolean }>();
    for (const row of await listPendingStorePickups()) {
      if (!user.permissions.includes(storePickupPermissions[row.kind]) || deliveredIds.has(row.id) ||
          (mondayAvailable && row.source === 'monday-pod' && !pendingPodIds.has(row.id))) continue;
      const key = row.kind === 'reserva' ? row.kind + ':' + row.reference : row.id;
      const group = groups.get(key) ?? { id: row.id, kind: row.kind, orderNumber: row.reference, customerName: row.customer,
        details: [], needsMondaySync: false, canUndoPreparation: false, undoPending: false };
      if (row.details) group.details.push(row.details);
      const preparedHere = row.source === 'preparation' || preparedPodIds.has(row.id);
      group.needsMondaySync ||= unsyncedIds.has(row.id) && preparedHere;
      group.undoPending ||= isStorePickupUndoInProgress(row.source);
      group.canUndoPreparation ||= row.kind === 'reserva' && (preparedHere || group.undoPending);
      groups.set(key, group);
    }
    const wooRows = await wooPickups;
    if (!wooRows) warnings.push('No se pudieron cargar los pedidos de WooCommerce. Las demás recogidas siguen disponibles.');
    const rows = [...groups.values(), ...(wooRows ?? [])];
    return NextResponse.json({ rows, warning: warnings.join(' ') });
  } catch {
    return error('No se pudo cargar el registro de recogidas.', 502);
  }
}

/** Actualiza parcialmente datos de api / store pickups tras validar la solicitud y los permisos. */
export async function PATCH(request: Request) {
  const user = await getSessionUser(request);
  if (!user?.permissions.includes('reservas'))
    return error('Sin permiso para preparar reservas.', user ? 403 : 401);
  const body = await request.json().catch(() => null) as { id?: unknown; action?: unknown } | null;
  if (typeof body?.id !== 'string' || !/^reserva:\d+$/.test(body.id) || body.id.length > 200)
    return error('La referencia de recogida no es válida.', 400);
  const token = (env as unknown as Record<string, string>).MONDAY_API_TOKEN;
  if (!token) return error('Monday no está configurado.', 503);

  if (body.action === 'undo-preparation') {
    try {
      const reference = await undoStoreReservationPreparation(body.id, token);
      return reference ? NextResponse.json({ reference, status: 'PARA PREPARAR' })
        : error('La preparación ya no se puede deshacer. Revisa si la reserva tiene firma o si hay otra operación en curso.', 409);
    } catch (cause) {
      const detail = cause instanceof Error ? ` ${cause.message}` : '';
      return error(`No se pudo completar la reversión. Puedes reintentar desde Recogidas en tienda.${detail}`, 502);
    }
  }
  if (body.action !== undefined) return error('La acción de recogida no es válida.', 400);

  try {
    const pickup = await env.DB.prepare("SELECT * FROM store_pickup_queue WHERE id = ? AND collected_at IS NULL AND source <> 'undone'")
      .bind(body.id).first<PendingStorePickup>();
    if (!pickup || pickup.kind !== 'reserva') return error('La reserva ya no está pendiente de recogida.', 404);
    const { results: prepared } = await env.DB.prepare(`SELECT q.id FROM store_pickup_queue q
      WHERE q.kind = 'reserva' AND q.reference = ? AND q.collected_at IS NULL AND (
        q.source = 'preparation' OR EXISTS (
          SELECT 1 FROM prepared_dispatch_history h WHERE h.id = q.id AND h.treatment = 'dispatch-store'
        )
      )`)
      .bind(pickup.reference).all<{ id: string }>();
    const preparedIds = new Set(prepared.map(({ id }) => id));
    const records = (await lookupMondayRecords(pickup.reference, token)).filter((row) => row.kind === 'reserva' &&
      preparedIds.has('reserva:' + row.id) && reservationReference(row.reference) === reservationReference(pickup.reference) &&
      isStorePickupReservation(row.observations) && searchKey(row.podDelivered) !== 'OK' && canPrepareReservation(row));
    if (!records.length) return error('No se encontró la reserva preparada en Monday.', 409);
    const signed = await env.DB.prepare(`SELECT 1 FROM order_notes WHERE pickup_signature IS NOT NULL AND id IN (
      SELECT 'RECOGIDA-TIENDA-' || id FROM store_pickup_queue
      WHERE kind = 'reserva' AND reference = ? AND collected_at IS NULL
    )`).bind(pickup.reference).first();
    if (signed) return error('La reserva ya tiene firma. Finaliza la recogida para actualizar Monday.', 409);
    const undoing = await env.DB.prepare(`SELECT 1 FROM store_pickup_queue WHERE kind = 'reserva' AND reference = ?
      AND collected_at IS NULL AND (source = 'undo-pending' OR source LIKE 'undoing:%')`).bind(pickup.reference).first();
    if (undoing) return error('Termina de deshacer la preparación antes de sincronizarla.', 409);

    for (const row of records) await markMondayReservationPrepared(row, token);
    return NextResponse.json({ ok: true });
  } catch {
    return error('No se pudo sincronizar la reserva con Monday. Vuelve a intentarlo.', 502);
  }
}

/** Crea o ejecuta datos de api / store pickups tras validar la solicitud y los permisos. */
export async function POST(request: Request) {
  const user = await getSessionUser(request);
  if (!user) return error('Debes iniciar sesión.', 401);
  const body = await request.json().catch(() => null) as { id?: unknown; sameCustomer?: unknown; recipient?: unknown; signature?: unknown } | null;
  if (typeof body?.id !== 'string' || body.id.length > 200)
    return error('La referencia de recogida no es válida.', 400);
  const sqlDb = env.DB;
  try {
    const row = await sqlDb.prepare('SELECT * FROM store_pickup_queue WHERE id = ?').bind(body.id).first<PendingStorePickup>();
    if (!row || row.source === 'undone') return error('No se encontró la recogida de tienda.', 404);
    if (!user.permissions.includes(storePickupPermissions[row.kind]))
      return error('Sin permiso para registrar esta recogida.', 403);
    const group = row.kind === 'reserva' && !row.collected_at
      ? (await sqlDb.prepare("SELECT * FROM store_pickup_queue WHERE kind = 'reserva' AND reference = ? AND collected_at IS NULL AND source <> 'undone' ORDER BY id")
          .bind(row.reference).all<PendingStorePickup>()).results
      : [row];
    if (group.some((item) => isStorePickupUndoInProgress(item.source)))
      return error('Termina de deshacer la preparación antes de registrar la recogida.', 409);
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
      const content = `Recogida en tienda el ${storePickupDate(now)}. ${row.kind === 'reserva' ? 'Reserva' : 'Incidencia'} ${row.reference}. Cliente: ${row.customer || 'Sin nombre'}. Recogido por: ${recipient}.`;
      await sqlDb.prepare(`INSERT INTO order_notes (id, order_number, kind, content, pickup_signature, author_email, author_name, created_at)
        SELECT ?, ?, 'nota', ?, ?, ?, ?, ? FROM store_pickup_queue anchor
        WHERE anchor.id = ? AND anchor.collected_at IS NULL AND anchor.source <> 'undone' AND NOT EXISTS (
          SELECT 1 FROM store_pickup_queue active WHERE anchor.kind = 'reserva' AND active.kind = 'reserva'
            AND active.reference = anchor.reference AND active.collected_at IS NULL
            AND (active.source = 'undo-pending' OR active.source LIKE 'undoing:%')
        ) ON CONFLICT(id) DO NOTHING`)
        .bind(noteId, reference, content, JSON.stringify(body.signature), actor.email, actor.displayName, now.getTime(), row.id).run();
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
