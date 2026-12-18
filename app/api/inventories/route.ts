/**
 * DOCUMENTACIÓN PADDYTOOLS
 * Ruta API responsable de inventarios.
 * Consulta esta cabecera y los comentarios de las funciones exportadas antes de modificar el archivo.
 */
import { NextRequest, NextResponse } from 'next/server';
import { and, desc, eq, sql } from 'drizzle-orm';
import { getDb } from '@/db';
import { inventoryCatalog, inventoryItems, inventorySessions, inventoryStmReference } from '@/db/schema';
import { getSessionUser } from '@/lib/auth';
import { sessionActor } from '@/lib/session-operator';
import { inventoryCodeCandidates, inventoryStockCode, normalizeInventoryCode } from '@/lib/inventory-catalog';

const cleanBarcode = normalizeInventoryCode;

async function sessionWithItems(id: string) {
  const db = getDb();
  const [[session], rawItems] = await db.batch([
    db.select().from(inventorySessions).where(eq(inventorySessions.id, id)).limit(1),
    db.select().from(inventoryItems).where(eq(inventoryItems.sessionId, id))
      .orderBy(desc(inventoryItems.lastScannedAt)),
  ]);
  if (!session) return null;
  const itemCodes = rawItems.map((item) => inventoryCodeCandidates(item.barcode));
  const codes = [...new Set(itemCodes.flat())];
  // D1 limita el número de parámetros de cada consulta. El JSON ocupa uno solo.
  const catalogRows = codes.length
    ? await db.select().from(inventoryCatalog)
      .where(sql`${inventoryCatalog.code} IN (SELECT value FROM json_each(${JSON.stringify(codes)}))`)
    : [];
  const [reference] = await db.select().from(inventoryStmReference).where(eq(inventoryStmReference.sessionId, id));
  const stock = new Map<string, number>(reference ? JSON.parse(reference.stockJson) : []);
  const catalog = new Map(catalogRows.map((row) => [row.code, row]));
  const items = rawItems.map((item, index) => {
    const code = itemCodes[index].find((candidate) => catalog.has(candidate));
    const product = code ? catalog.get(code) : undefined;
    return {
      ...item,
      article: product?.article || '',
      description: product?.description || '',
      color: product?.color || '',
      colorDescription: product?.colorDescription || '',
      size: product?.size || '',
      sourceCode: product?.sourceCode || '',
      stmQuantity: stock.get(inventoryStockCode(item.barcode))
        ?? stock.get(inventoryStockCode(product?.sourceCode)) ?? null,
    };
  });
  return { ...session, items, stmStockImportedAt: reference?.importedAt ?? null };
}

/** Consulta y devuelve datos de inventarios tras validar la solicitud y los permisos. */
export async function GET(request: NextRequest) {
  const user = await getSessionUser(request);
  if (!user)
    return NextResponse.json({ error: 'Debes iniciar sesión.' }, { status: 401 });
  const id = request.nextUrl.searchParams.get('id')?.trim();
  if (id) {
    const session = await sessionWithItems(id);
    return session
      ? NextResponse.json({ session })
      : NextResponse.json({ error: 'Inventario no encontrado.' }, { status: 404 });
  }
  const sessions = await getDb()
    .select()
    .from(inventorySessions)
    .orderBy(desc(inventorySessions.updatedAt));
  return NextResponse.json({ sessions });
}

/** Crea o ejecuta datos de inventarios tras validar la solicitud y los permisos. */
export async function POST(request: NextRequest) {
  const user = await getSessionUser(request);
  if (!user)
    return NextResponse.json({ error: 'Debes iniciar sesión.' }, { status: 401 });
  const body = (await request.json()) as Record<string, unknown>;
  const action = String(body.action || 'create');
  const db = getDb();
  const now = new Date();

  if (action === 'create') {
    const warehouse = String(body.warehouse || '').trim().toUpperCase().slice(0, 80);
    const season = String(body.season || '').trim().toUpperCase().slice(0, 80);
    const countDate = String(body.countDate || '').slice(0, 10);
    if (!warehouse || !/^\d{4}-\d{2}-\d{2}$/.test(countDate))
      return NextResponse.json(
        { error: 'Indica el almacén y la fecha del inventario.' },
        { status: 400 },
      );
    const id = `INV-${crypto.randomUUID()}`;
    const [session] = await db.insert(inventorySessions).values({
      id,
      warehouse,
      season,
      countDate,
      status: 'draft',
      createdByEmail: sessionActor(user).email,
      createdByName: sessionActor(user).displayName,
      createdAt: now,
      updatedAt: now,
    }).returning();
    return NextResponse.json({ session: { ...session, items: [] } }, { status: 201 });
  }

  const sessionId = String(body.sessionId || '').trim();
  if (action === 'scan') {
    const barcode = cleanBarcode(body.barcode);
    if (barcode) {
      const timestamp = now.getTime();
      const client = db.$client;
      // D1 ejecuta el lote en una transacción. Los recuentos antiguos pueden
      // tener duplicados, así que seguimos incrementando una sola línea.
      const [, , sessionUpdate] = await client.batch([
        client.prepare(`UPDATE inventory_items
          SET quantity = quantity + 1, last_scanned_at = max(last_scanned_at, ?)
          WHERE id = (SELECT id FROM inventory_items WHERE session_id = ? AND barcode = ? LIMIT 1)
          AND EXISTS (SELECT 1 FROM inventory_sessions WHERE id = ? AND status = 'draft')`)
          .bind(timestamp, sessionId, barcode, sessionId),
        client.prepare(`INSERT INTO inventory_items (id, session_id, barcode, quantity, first_scanned_at, last_scanned_at)
          SELECT ?, id, ?, 1, ?, ? FROM inventory_sessions WHERE id = ? AND status = 'draft'
          AND NOT EXISTS (SELECT 1 FROM inventory_items WHERE session_id = ? AND barcode = ?)`)
          .bind(`INVI-${crypto.randomUUID()}`, barcode, timestamp, timestamp, sessionId, sessionId, barcode),
        client.prepare("UPDATE inventory_sessions SET updated_at = max(updated_at, ?) WHERE id = ? AND status = 'draft'")
          .bind(timestamp, sessionId),
      ]);
      if (sessionUpdate.meta.changes) return NextResponse.json({ session: await sessionWithItems(sessionId) });
    }
  }

  const [session] = await db
    .select()
    .from(inventorySessions)
    .where(eq(inventorySessions.id, sessionId))
    .limit(1);
  if (!session)
    return NextResponse.json({ error: 'Inventario no encontrado.' }, { status: 404 });
  if (session.status !== 'draft')
    return NextResponse.json(
      { error: 'Este inventario ya está cerrado y no admite cambios.' },
      { status: 409 },
    );

  if (action === 'scan')
    return NextResponse.json({ error: 'El código está vacío.' }, { status: 400 });

  return NextResponse.json({ error: 'Acción no reconocida.' }, { status: 400 });
}

/** Actualiza parcialmente datos de inventarios tras validar la solicitud y los permisos. */
export async function PATCH(request: NextRequest) {
  const user = await getSessionUser(request);
  if (!user)
    return NextResponse.json({ error: 'Debes iniciar sesión.' }, { status: 401 });
  const body = (await request.json()) as Record<string, unknown>;
  const sessionId = String(body.sessionId || '').trim();
  const action = String(body.action || 'quantity');
  const db = getDb();
  const [session] = await db
    .select()
    .from(inventorySessions)
    .where(eq(inventorySessions.id, sessionId))
    .limit(1);
  if (!session)
    return NextResponse.json({ error: 'Inventario no encontrado.' }, { status: 404 });
  const now = new Date();

  if (action === 'export_stm') {
    if (session.status === 'draft')
      return NextResponse.json(
        { error: 'Cierra el inventario antes de exportarlo a STM.' },
        { status: 409 },
      );
    const items = await db
      .select({ id: inventoryItems.id })
      .from(inventoryItems)
      .where(eq(inventoryItems.sessionId, sessionId))
      .limit(1);
    if (!items.length)
      return NextResponse.json({ error: 'El inventario está vacío.' }, { status: 400 });
    await db
      .update(inventorySessions)
      .set({
        status: 'exported',
        stmExportedAt: now,
        stmExportedByEmail: sessionActor(user).email,
        stmExportedByName: sessionActor(user).displayName,
        updatedAt: now,
      })
      .where(eq(inventorySessions.id, sessionId));
    return NextResponse.json({ session: await sessionWithItems(sessionId) });
  }

  if (session.status !== 'draft')
    return NextResponse.json({ error: 'El inventario está cerrado.' }, { status: 409 });

  if (action === 'import_stm_stock') {
    const stock = new Map<string, number>();
    if (!Array.isArray(body.stock) || !body.stock.length || body.stock.length > 20000)
      return NextResponse.json({ error: 'El listado debe contener entre 1 y 20.000 referencias.' }, { status: 400 });
    for (const row of body.stock) {
      if (!Array.isArray(row) || typeof row[0] !== 'string' || !row[0].trim() ||
          row[0].length > 40 || !Number.isSafeInteger(row[1]))
        return NextResponse.json({ error: 'El listado contiene códigos o cantidades inválidos.' }, { status: 400 });
      const key = inventoryStockCode(row[0]);
      if (!key || (stock.has(key) && stock.get(key) !== row[1]))
        return NextResponse.json({ error: `Código inválido o con cantidades distintas: ${row[0]}.` }, { status: 400 });
      stock.set(key, row[1]);
    }
    const reference = { sessionId, stockJson: JSON.stringify([...stock]), importedAt: now.toISOString() };
    await db.insert(inventoryStmReference).values(reference).onConflictDoUpdate({
      target: inventoryStmReference.sessionId,
      set: { stockJson: reference.stockJson, importedAt: reference.importedAt },
    });
    return NextResponse.json({ session: await sessionWithItems(sessionId) });
  }

  if (action === 'close') {
    const items = await db
      .select({ id: inventoryItems.id })
      .from(inventoryItems)
      .where(eq(inventoryItems.sessionId, sessionId))
      .limit(1);
    if (!items.length)
      return NextResponse.json(
        { error: 'No puedes cerrar un inventario vacío.' },
        { status: 400 },
      );
    await db
      .update(inventorySessions)
      .set({ status: 'closed', closedAt: now, updatedAt: now })
      .where(eq(inventorySessions.id, sessionId));
    return NextResponse.json({ session: await sessionWithItems(sessionId) });
  }

  const itemId = String(body.itemId || '').trim();
  const quantity = Math.max(0, Math.min(999999, Number(body.quantity) || 0));
  const [item] = await db
    .select()
    .from(inventoryItems)
    .where(
      and(eq(inventoryItems.id, itemId), eq(inventoryItems.sessionId, sessionId)),
    )
    .limit(1);
  if (!item)
    return NextResponse.json({ error: 'Lectura no encontrada.' }, { status: 404 });
  if (quantity === 0) await db.delete(inventoryItems).where(eq(inventoryItems.id, itemId));
  else
    await db
      .update(inventoryItems)
      .set({ quantity, lastScannedAt: now })
      .where(eq(inventoryItems.id, itemId));
  await db
    .update(inventorySessions)
    .set({ updatedAt: now })
    .where(eq(inventorySessions.id, sessionId));
  return NextResponse.json({ session: await sessionWithItems(sessionId) });
}
