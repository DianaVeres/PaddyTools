/**
 * DOCUMENTACIÓN PADDYTOOLS
 * Ruta API responsable de api / order preparation / history.
 * Consulta esta cabecera y los comentarios de las funciones exportadas antes de modificar el archivo.
 */
import { env } from 'cloudflare:workers';
import { NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth';

const pageSize = 50;
const isoDate = /^\d{4}-\d{2}-\d{2}$/;
const dispatchKinds = [
  { kind: 'reserva', permission: 'reservas' },
  { kind: 'incidencia', permission: 'incidencias' },
] as const;

/** Consulta y devuelve datos de api / order preparation / history tras validar la solicitud y los permisos. */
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

  const sources: string[] = [];
  if (!kind || kind === 'pedido') {
    sources.push(`
      SELECT 'pedido:' || order_id AS id, 'pedido' AS kind, order_number AS orderNumber,
        customer_name AS customerName, units, completed_by_name AS completedByName,
        completed_at AS completedAt, archived_at AS archivedAt, treatment, woo_status AS wooStatus,
        completion_date AS preparedDate, NULL AS pickupId
      FROM order_preparation_completions
      WHERE completion_date BETWEEN ?1 AND ?2
        AND (order_number LIKE ?3 OR customer_name LIKE ?4)
    `);
  }
  for (const dispatch of dispatchKinds) {
    if ((!kind || kind === dispatch.kind) && user.permissions.includes(dispatch.permission)) {
      sources.push(`
        SELECT id, kind, reference AS orderNumber, customer AS customerName, units,
          prepared_by AS completedByName, prepared_at AS completedAt, NULL AS archivedAt,
          treatment, '' AS wooStatus, prepared_date AS preparedDate, pickup_id AS pickupId
        FROM prepared_dispatch_history
        WHERE kind = '${dispatch.kind}' AND prepared_date BETWEEN ?1 AND ?2
          AND (reference LIKE ?3 OR customer LIKE ?4)
      `);
    }
  }
  if (!sources.length) return NextResponse.json({ rows: [], hasMore: false });

  try {
    const { results: rows } = await env.DB.prepare(`
      WITH page AS (
        ${sources.join(' UNION ALL ')}
        ORDER BY preparedDate DESC, completedAt DESC, id DESC
        LIMIT ?5 OFFSET ?6
      )
      SELECT page.id, page.kind, page.orderNumber, page.customerName, page.units, page.completedByName,
        page.completedAt, page.archivedAt,
        CASE WHEN pickup.collected_at IS NOT NULL THEN 'dispatch-collected' ELSE page.treatment END AS treatment,
        page.wooStatus, page.preparedDate
      FROM page
      LEFT JOIN store_pickup_queue pickup ON page.treatment = 'dispatch-store' AND pickup.id = page.pickupId
      ORDER BY page.preparedDate DESC, page.completedAt DESC, page.id DESC
    `).bind(
      from || '0000-01-01', to || '9999-12-31',
      '%' + query.replace(/^#/, '') + '%', '%' + query + '%', pageSize + 1, (page - 1) * pageSize,
    ).all();
    return NextResponse.json({ rows: rows.slice(0, pageSize), hasMore: rows.length > pageSize });
  } catch {
    return NextResponse.json({ error: 'No se pudo cargar el registro de preparados.' }, { status: 502 });
  }
}
