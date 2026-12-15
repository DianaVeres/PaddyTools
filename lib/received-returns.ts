import { desc } from 'drizzle-orm';
import { getDb } from '@/db';
import { orderReturns } from '@/db/schema';
import { foldSearchText } from '@/lib/global-search';
import { loadWooReturnDetails, loadWooReturnDetailsBatch } from '@/lib/woo-order-detail';

const pageSize = 50;

export async function listReceivedReturns(
  page: number,
  filters: { from: string; to: string; status: string; query: string },
  config: Record<string, string>,
) {
  const db = getDb();
  const query = foldSearchText(filters.query);
  const filtered = Boolean(filters.from || filters.to || filters.status || query);
  const orders = new Map<number, Awaited<ReturnType<typeof loadWooReturnDetails>> | null>();
  let skip = filtered ? page * pageSize : 0;
  let incomplete = false;
  const rows = [];

  for (let offset = filtered ? 0 : page * pageSize; ; offset += pageSize) {
    const batch = await db.select().from(orderReturns)
      .orderBy(desc(orderReturns.receivedAt), desc(orderReturns.id))
      .limit(filtered ? pageSize : pageSize + 1).offset(offset);
    const ids = [...new Set(batch.map((row) => row.orderId))]
      .filter((id) => !orders.has(id));
    if (ids.length > 1) {
      try {
        const details = await loadWooReturnDetailsBatch(ids, config);
        for (const [id, order] of details) orders.set(id, order);
      } catch {
        // The individual endpoint remains available if the collection query fails.
      }
    }
    const remaining = ids.filter((id) => !orders.has(id));
    for (let start = 0; start < remaining.length; start += 8) {
      await Promise.all(remaining.slice(start, start + 8).map(async (id) => {
        try {
          orders.set(id, await loadWooReturnDetails(id, config));
        } catch {
          incomplete = true;
          orders.set(id, null);
        }
      }));
    }
    for (const row of batch) {
      const order = orders.get(row.orderId);
      const customer = order?.customer ?? '';
      const orderDate = order?.date ?? '';
      const attended = order?.attended ?? null;
      if (query && !foldSearchText(row.orderNumber).includes(query) && !foldSearchText(customer).includes(query)) continue;
      if ((filters.from && (!orderDate || orderDate < filters.from)) ||
          (filters.to && (!orderDate || orderDate > filters.to))) continue;
      if (filters.status && attended !== (filters.status === 'ok')) continue;
      if (skip > 0) { skip--; continue; }
      rows.push({ ...row, customer, orderDate, attended });
      if (rows.length > pageSize) return { rows: rows.slice(0, pageSize), hasMore: true, incomplete };
    }
    if (!filtered || batch.length < pageSize) return { rows, hasMore: false, incomplete };
  }
}
