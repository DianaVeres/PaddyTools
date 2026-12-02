import { and, desc, gte, like, lte, or } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { getDb } from '@/db';
import { orderPreparationCompletions as orders } from '@/db/schema';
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
  const page = Number(params.get('page') || 1);
  if ((from && !isoDate.test(from)) || (to && !isoDate.test(to)) || (from && to && from > to) ||
      !Number.isSafeInteger(page) || page < 1 || page > 10000)
    return NextResponse.json({ error: 'Revisa el rango de fechas.' }, { status: 400 });
  try {
    const rows = await getDb().select({
      orderId: orders.orderId, orderNumber: orders.orderNumber, customerName: orders.customerName,
      units: orders.units, products: orders.products, completedByName: orders.completedByName,
      completedAt: orders.completedAt, archivedAt: orders.archivedAt,
      treatment: orders.treatment, wooStatus: orders.wooStatus,
    }).from(orders).where(and(
      from ? gte(orders.completionDate, from) : undefined,
      to ? lte(orders.completionDate, to) : undefined,
      query ? or(like(orders.orderNumber, '%' + query.replace(/^#/, '') + '%'), like(orders.customerName, '%' + query + '%')) : undefined,
    )).orderBy(desc(orders.completionDate), desc(orders.completedAt), desc(orders.orderId))
      .limit(pageSize + 1).offset((page - 1) * pageSize);
    return NextResponse.json({ rows: rows.slice(0, pageSize), hasMore: rows.length > pageSize });
  } catch {
    return NextResponse.json({ error: 'No se pudo cargar el registro de pedidos preparados.' }, { status: 502 });
  }
}
