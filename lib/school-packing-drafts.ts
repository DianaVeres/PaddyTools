import { env } from 'cloudflare:workers';
import { eq, inArray } from 'drizzle-orm';
import { getDb, getPackingDb } from '@/db';
import { packingListDrafts, packingListOrders } from '@/db/schema';
import { normalizePackingScannerInput, packingReferenceFromQr, parsePackingBoxes } from '@/lib/packing-references';
import { packingSchoolKey } from '@/lib/school-matching';
import { preparationRoute } from '@/lib/order-preparation-routing';
import { searchKey } from '@/lib/global-search';
import { loadSchoolReadyPackingOrders } from '@/lib/woo-order-preparation';
import type { SessionOperator } from '@/lib/session-operator';

export function preparationCollege(shippingMethod: string, school: string) {
  if (preparationRoute(shippingMethod, false).treatment !== 'school-ready') return '';
  return shippingMethod.match(/^(?:v[ií]a\s+)?env[ií]o\s+(?:gratuito\s+)?(?:a|al)\s+(.+)$/i)?.[1]?.trim() || school;
}

export function reservationCollege(observations: string, school: string) {
  const delivery = searchKey(observations);
  return /\bENTREGA (?:EN )?(?:EL )?COLEGIO\b/.test(delivery) &&
    !/\b(?:DOMICILIO|RECOGIDA EN TIENDA)\b/.test(delivery) ? school : '';
}

export async function syncExistingSchoolOrders(config: Record<string, string>, actor: SessionOperator) {
  const orders = (await loadSchoolReadyPackingOrders(config)).flatMap((order) => {
    const school = preparationCollege(order.shippingMethod, order.school);
    const reference = packingReferenceFromQr(order.number);
    return school && reference ? [{ sourceId: 'pedido:' + order.id, school, reference, actor }] : [];
  });
  const sqlDb = env.DB;
  const seen = new Set<string>();
  for (let start = 0; start < orders.length; start += 80) {
    const ids = orders.slice(start, start + 80).map((order) => order.sourceId);
    const existing = await sqlDb.prepare(
      'SELECT source_id FROM school_packing_sources WHERE source_id IN (' + ids.map(() => '?').join(',') + ')',
    ).bind(...ids).all<{ source_id: string }>();
    for (const row of existing.results) seen.add(row.source_id);
  }
  const unseen = orders.filter((order) => !seen.has(order.sourceId));
  const packed = await packedSchoolReferences(unseen.map((order) => order.reference));
  for (const order of unseen)
    if (!packed.has(order.reference)) await addSchoolPackingReference(order, packed);
}

export async function packedSchoolReferences(references: string[]) {
  const keys = [...new Set(references)];
  const packed = new Set<string>();
  for (let start = 0; start < keys.length; start += 80) {
    const rows = await getPackingDb().select({ reference: packingListOrders.orderNumber }).from(packingListOrders)
      .where(inArray(packingListOrders.orderNumber, keys.slice(start, start + 80)));
    for (const row of rows) packed.add(row.reference);
  }
  return packed;
}

export function remainingPackingBoxes(boxes: string, packed: Set<string>) {
  const parsed = parsePackingBoxes(boxes);
  if (!parsed.some((item) => packed.has(item.orderNumber))) return normalizePackingScannerInput(boxes.trim() + '\n').trim();
  const groups = new Map<string, string[]>();
  for (const item of parsed) {
    if (packed.has(item.orderNumber)) continue;
    const group = groups.get(item.box) ?? [];
    group.push(item.orderNumber);
    groups.set(item.box, group);
  }
  return [...groups].map(([box, refs]) => box + ': ' + refs.join(', ')).join('\n');
}

export async function addSchoolPackingReference(input: {
  sourceId: string; school: string; reference: string; actor: SessionOperator;
}, knownPacked?: Set<string>) {
  const reference = packingReferenceFromQr(input.reference);
  const school = input.school.trim().toUpperCase();
  const key = packingSchoolKey(school);
  if (!reference || !key) throw new Error('Falta el colegio o la referencia para el borrador.');
  const draftId = 'PLD-AUTO-' + key;
  const db = getDb();
  const sqlDb = env.DB;
  if ((knownPacked ?? await packedSchoolReferences([reference])).has(reference)) return false;

  const day = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Madrid' }).format(new Date());
  const [year, month] = day.split('-').map(Number);
  for (let attempt = 0; attempt < 5; attempt++) {
    const [existing] = await db.select().from(packingListDrafts).where(eq(packingListDrafts.id, draftId)).limit(1);
    const alreadyPresent = existing && parsePackingBoxes(existing.boxes).some((item) => item.orderNumber === reference);
    const version = existing?.updatedAt.getTime() ?? null;
    const updatedAt = Math.max(Date.now(), (version ?? 0) + 1);
    const claim = crypto.randomUUID();
    const [claimed] = await sqlDb.batch([
      sqlDb.prepare(`INSERT INTO school_packing_sources (source_id, claim)
        SELECT ?, ? WHERE (SELECT updated_at FROM packing_list_drafts WHERE id = ?) IS ?
        ON CONFLICT(source_id) DO NOTHING`).bind(input.sourceId, claim, draftId, version),
      sqlDb.prepare(`INSERT INTO packing_list_drafts
        (id, school, shipping_date, order_year, order_month, boxes, created_by_email, created_by_name, created_at, updated_at)
        SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
        WHERE EXISTS (SELECT 1 FROM school_packing_sources WHERE source_id = ? AND claim = ?) AND ? = 0
        ON CONFLICT(id) DO UPDATE SET boxes = excluded.boxes, updated_at = excluded.updated_at`)
        .bind(draftId, school, day, year, month, existing ? normalizePackingScannerInput(existing.boxes.trim() + '\n' + reference + '\n').trim() : 'CAJA 1: ' + reference,
          input.actor.email, input.actor.displayName, updatedAt, updatedAt, input.sourceId, claim, Number(Boolean(alreadyPresent))),
    ]);
    if (claimed.meta.changes) return !alreadyPresent;
    const recorded = await sqlDb.prepare('SELECT 1 FROM school_packing_sources WHERE source_id = ?')
      .bind(input.sourceId).first();
    if (recorded) return false;
  }
  throw new Error('El borrador está siendo actualizado. Vuelve a intentarlo.');
}
