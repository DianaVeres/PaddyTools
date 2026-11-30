import { env } from 'cloudflare:workers';
import { NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth';
import { sessionActor } from '@/lib/session-operator';
import { isPickupSignature, storePickupDate } from '@/lib/store-pickup';

export async function POST(request: Request) {
  const user = await getSessionUser(request);
  if (!user?.permissions.includes('pedidos'))
    return NextResponse.json({ error: 'Sin permiso para registrar recogidas de tienda.' }, { status: user ? 403 : 401 });

  const body = await request.json().catch(() => null) as {
    orderId?: unknown; completedAt?: unknown; sameCustomer?: unknown; recipient?: unknown; signature?: unknown;
  } | null;
  const orderId = body?.orderId;
  const completedAt = typeof body?.completedAt === 'string' ? Date.parse(body.completedAt) : NaN;
  const sameCustomer = body?.sameCustomer === true;
  const recipient = typeof body?.recipient === 'string' ? body.recipient.trim().replace(/\s+/g, ' ') : '';
  if (typeof orderId !== 'number' || !Number.isSafeInteger(orderId) || orderId <= 0 ||
      !Number.isFinite(completedAt) || (!sameCustomer && (!recipient || recipient.length > 160)) ||
      !isPickupSignature(body?.signature))
    return NextResponse.json({ error: 'Indica quién recoge el pedido y añade su firma.' }, { status: 400 });

  const noteId = `RECOGIDA-${orderId}-${completedAt}`;
  const actor = sessionActor(user);
  const now = new Date();
  try {
    const db = env.DB;
    const results = await db.batch<{ content: string; pickup_signature: string }>([
      db.prepare(`
        INSERT INTO order_notes (id, order_number, kind, content, author_email, author_name, created_at, pickup_signature)
        SELECT ?, upper(trim(order_number)), 'nota',
          'Recogida en tienda el ' || ? || '. Pedido ' || order_number ||
          '. Cliente: ' || coalesce(nullif(trim(customer_name), ''), 'Sin nombre') ||
          '. Recogido por: ' || CASE WHEN ? = 1 THEN trim(customer_name) ELSE ? END || '.',
          ?, ?, ?, ?
        FROM order_preparation_completions
        WHERE order_id = ? AND completed_at = ? AND treatment = 'store-ready'
          AND archived_at IS NULL AND (? = 0 OR trim(customer_name) <> '')
        ON CONFLICT(id) DO NOTHING
      `).bind(noteId, storePickupDate(now), Number(sameCustomer), recipient, actor.email, actor.displayName,
        now.getTime(), JSON.stringify(body.signature), orderId, completedAt, Number(sameCustomer)),
      db.prepare(`
        UPDATE order_preparation_completions SET archived_at = coalesce(archived_at, ?)
        WHERE order_id = ? AND completed_at = ? AND treatment = 'store-ready'
          AND EXISTS (SELECT 1 FROM order_notes WHERE id = ? AND pickup_signature IS NOT NULL)
        RETURNING order_id
      `).bind(now.getTime(), orderId, completedAt, noteId),
      db.prepare('SELECT content, pickup_signature FROM order_notes WHERE id = ?').bind(noteId),
    ]);
    if (!results[1].results.length)
      return NextResponse.json({ error: 'El pedido ya no está disponible para esta recogida o le falta el nombre del cliente.' }, { status: 409 });
    return NextResponse.json({ receipt: results[2].results[0] });
  } catch {
    return NextResponse.json({ error: 'No se pudo guardar la recogida firmada. Inténtalo de nuevo.' }, { status: 502 });
  }
}
