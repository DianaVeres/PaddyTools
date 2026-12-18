/**
 * DOCUMENTACIÓN PADDYTOOLS
 * Ruta API responsable de api / order preparation / pickup.
 * Consulta esta cabecera y los comentarios de las funciones exportadas antes de modificar el archivo.
 */
import { env } from 'cloudflare:workers';
import { and, eq, sql } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { getDb } from '@/db';
import { orderNotes, orderPreparationCompletions } from '@/db/schema';
import { getSessionUser } from '@/lib/auth';
import { normalizeOrderNoteReference } from '@/lib/order-note';
import { wooStatusSlugByName } from '@/lib/order-preparation-routing';
import { sessionActor } from '@/lib/session-operator';
import { externalPickupVersion, isPickupSignature, storePickupDate } from '@/lib/store-pickup';
import { loadPreparationOrder, loadPreparationStatuses } from '@/lib/woo-order-preparation';
import { wooFetch, wooResponseJson } from '@/lib/woocommerce';

const error = (message: string, status: number) => NextResponse.json({ error: message }, { status });

/** Crea o ejecuta datos de api / order preparation / pickup tras validar la solicitud y los permisos. */
export async function POST(request: Request) {
  const user = await getSessionUser(request);
  if (!user?.permissions.includes('pedidos'))
    return error('Sin permiso para registrar recogidas de tienda.', user ? 403 : 401);

  const body = await request.json().catch(() => null) as {
    orderId?: unknown; completedAt?: unknown; sameCustomer?: unknown; recipient?: unknown; signature?: unknown;
  } | null;
  const orderId = body?.orderId;
  const completedAt = typeof body?.completedAt === 'string' ? Date.parse(body.completedAt) : NaN;
  if (typeof orderId !== 'number' || !Number.isSafeInteger(orderId) || orderId <= 0 || !Number.isFinite(completedAt))
    return error('El pedido no es válido.', 400);

  const db = getDb();
  const config = env as unknown as Record<string, string>;
  try {
    const [order, statuses, [completion]] = await Promise.all([
      loadPreparationOrder(orderId, config),
      loadPreparationStatuses(config),
      db.select({ completedAt: orderPreparationCompletions.completedAt }).from(orderPreparationCompletions)
        .where(eq(orderPreparationCompletions.orderId, orderId)).limit(1),
    ]);
    if (order.id !== orderId || (completion?.completedAt ?? externalPickupVersion(order.dateCreated)).getTime() !== completedAt)
      return error('El pedido ha cambiado. Actualiza el listado antes de continuar.', 409);

    const available = wooStatusSlugByName(statuses, 'Disponible para recogida en tienda');
    const delivered = wooStatusSlugByName(statuses, 'Pedido entregado');
    if (!available || !delivered) return error('No se encontraron los estados de recogida y entrega en WooCommerce.', 502);

    const noteId = `RECOGIDA-${orderId}-${completedAt}`;
    const loadReceipt = () => db.select({
      content: orderNotes.content, pickup_signature: orderNotes.pickupSignature,
    }).from(orderNotes).where(eq(orderNotes.id, noteId)).limit(1);
    let [receipt] = await loadReceipt();
    if (order.status !== available && !(order.status === delivered && receipt?.pickup_signature))
      return error('El pedido ya no está disponible para recoger en WooCommerce.', 409);

    const now = new Date();
    if (!receipt?.pickup_signature) {
      const recipient = body?.sameCustomer === true ? order.customer :
        typeof body?.recipient === 'string' ? body.recipient.trim().replace(/\s+/g, ' ') : '';
      if (!recipient || recipient.length > 160 || !isPickupSignature(body?.signature))
        return error('Indica quién recoge el pedido y añade su firma.', 400);
      const actor = sessionActor(user);
      await db.insert(orderNotes).values({
        id: noteId, orderNumber: normalizeOrderNoteReference(order.number), kind: 'nota',
        content: `Recogida en tienda el ${storePickupDate(now)}. Pedido ${order.number}. Cliente: ${order.customer || 'Sin nombre'}. Recogido por: ${recipient}.`,
        authorEmail: actor.email, authorName: actor.displayName, createdAt: now,
        pickupSignature: JSON.stringify(body.signature),
      }).onConflictDoNothing();
      [receipt] = await loadReceipt();
    }
    if (!receipt?.pickup_signature) return error('No se pudo guardar la firma.', 502);

    if (order.status !== delivered) {
      try {
        const response = await wooFetch(`orders/${orderId}`, config, {
          method: 'PUT', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: delivered }),
        });
        const updated = await wooResponseJson<{ status?: string }>(response);
        if (!response.ok || updated.status?.replace(/^wc-/, '') !== delivered) throw new Error();
      } catch {
        return error('La firma se guardó en Notas, pero WooCommerce no confirmó Pedido entregado. Vuelve a intentarlo.', 502);
      }
    }
    if (completion) await db.update(orderPreparationCompletions)
      .set({ archivedAt: sql`coalesce(${orderPreparationCompletions.archivedAt}, ${now.getTime()})`, wooStatus: delivered })
      .where(and(eq(orderPreparationCompletions.orderId, orderId), eq(orderPreparationCompletions.completedAt, completion.completedAt)));
    return NextResponse.json({ receipt });
  } catch {
    return error('No se pudo confirmar la recogida. Inténtalo de nuevo.', 502);
  }
}
