import { env } from 'cloudflare:workers';
import { NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth';

const pageSize = 50;
const isoDate = /^\d{4}-\d{2}-\d{2}$/;

export async function GET(request: Request) {
  const user = await getSessionUser(request);
  if (!user?.permissions.includes('pedidos'))
    return NextResponse.json({ error: 'Sin permiso para consultar pedidos preparados.' }, { status: user ? 403 : 401 });
  const params = new URL(request.url).searchParams;
  const from = params.get('from') || '';
  const to = params.get('to') || '';
  const query = (params.get('query') || '').trim().slice(0, 120);
  const kind = params.get('kind') || '';
  const page = Number(params.get('page') || 1);
  if (!['', 'pedido', 'reserva', 'incidencia'].includes(kind) || (from && !isoDate.test(from)) || (to && !isoDate.test(to)) || (from && to && from > to) ||
      !Number.isSafeInteger(page) || page < 1 || page > 10000)
    return NextResponse.json({ error: 'Revisa los filtros del registro.' }, { status: 400 });
  try {
    const { results: rows } = await env.DB.prepare(`
      WITH history AS (
        SELECT 'pedido:' || order_id AS id, 'pedido' AS kind, order_number AS orderNumber,
          customer_name AS customerName, units, completed_by_name AS completedByName,
          completed_at AS completedAt, archived_at AS archivedAt, treatment, woo_status AS wooStatus,
          completion_date AS preparedDate
        FROM order_preparation_completions
        UNION ALL
        SELECT id, kind, reference, customer, units, prepared_by, prepared_at, NULL,
          CASE WHEN treatment = 'dispatch-store' AND pickup.collected_at IS NOT NULL
            THEN 'dispatch-collected' ELSE treatment END, '', prepared_date
        FROM prepared_dispatch_history
        LEFT JOIN (SELECT id AS queue_id, collected_at FROM store_pickup_queue) pickup
          ON pickup.queue_id = prepared_dispatch_history.pickup_id
        WHERE (kind = 'reserva' AND ? = 1) OR (kind = 'incidencia' AND ? = 1)
      )
      SELECT * FROM history
      WHERE (? = '' OR kind = ?) AND preparedDate >= ? AND preparedDate <= ?
        AND (orderNumber LIKE ? OR customerName LIKE ?)
      ORDER BY preparedDate DESC, completedAt DESC, id DESC
      LIMIT ? OFFSET ?
    `).bind(
      Number(user.permissions.includes('reservas')), Number(user.permissions.includes('incidencias')),
      kind, kind, from || '0000-01-01', to || '9999-12-31',
      '%' + query.replace(/^#/, '') + '%', '%' + query + '%', pageSize + 1, (page - 1) * pageSize,
    ).all();
    return NextResponse.json({ rows: rows.slice(0, pageSize), hasMore: rows.length > pageSize });
  } catch {
    return NextResponse.json({ error: 'No se pudo cargar el registro de preparados.' }, { status: 502 });
  }
}
