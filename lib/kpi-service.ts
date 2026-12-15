import { and, gte, lt, sql } from 'drizzle-orm';
import { getDb, getPackingDb } from '@/db';
import { kpiWorkLogs, packingListOrders } from '@/db/schema';
import { listIncidents } from '@/lib/incident-query';
import { listPackingLists } from '@/lib/packing-list-store';
import { calculateKpiSnapshot, type KpiSnapshot } from '@/lib/kpi-metrics';
export type { KpiSnapshot } from '@/lib/kpi-metrics';

const normalizedEmail = (value: string) => value.trim().toLowerCase();

export function filterKpiWorkLogsByWorker<T extends { workerEmail: string }>(
  rows: T[],
  workerEmail = '',
) {
  const selected = normalizedEmail(workerEmail);
  return selected
    ? rows.filter((row) => normalizedEmail(row.workerEmail) === selected)
    : rows;
}

export async function buildKpiSnapshot(
  from: string,
  to: string,
  workerEmail = '',
): Promise<KpiSnapshot> {
  // The snapshot includes the whole final day, even for older logs with a time suffix.
  const endExclusive = to && to.slice(0, -1) + String.fromCharCode(to.charCodeAt(to.length - 1) + 1);
  const [allIncidents, allPackingLists, allPackingOrders, workLogs] =
    await Promise.all([
      listIncidents('all'),
      listPackingLists(),
      getPackingDb()
        .select({ shippingDate: packingListOrders.shippingDate })
        .from(packingListOrders),
      getDb().select({
        workDate: kpiWorkLogs.workDate,
        workerEmail: kpiWorkLogs.workerEmail,
        workerName: kpiWorkLogs.workerName,
        activity: kpiWorkLogs.activity,
        minutes: kpiWorkLogs.minutes,
        orders: kpiWorkLogs.orders,
        products: kpiWorkLogs.products,
        packingLists: kpiWorkLogs.packingLists,
      }).from(kpiWorkLogs)
        .where(and(
          from ? gte(kpiWorkLogs.workDate, from) : undefined,
          endExclusive ? lt(kpiWorkLogs.workDate, endExclusive) : undefined,
        ))
        .orderBy(sql`${kpiWorkLogs}.rowid`),
    ]);
  return calculateKpiSnapshot({
    from,
    to,
    incidents: allIncidents,
    packingLists: allPackingLists,
    packingOrders: allPackingOrders,
    workLogs: filterKpiWorkLogsByWorker(workLogs, workerEmail),
  });
}
