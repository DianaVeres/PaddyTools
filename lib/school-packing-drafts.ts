import { inArray } from 'drizzle-orm';
import { getPackingDb } from '@/db';
import { packingListOrders } from '@/db/schema';
import { normalizePackingScannerInput, parsePackingBoxes } from '@/lib/packing-references';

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
