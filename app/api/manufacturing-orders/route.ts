import { NextRequest, NextResponse } from 'next/server';
import { and, desc, eq } from 'drizzle-orm';
import { env } from 'cloudflare:workers';
import { getDb } from '@/db';
import { manufacturingOrders } from '@/db/schema';
import { getSessionUser } from '@/lib/auth';
import { manufacturingGroup } from '@/lib/manufacturing-destination';
import { isManufacturingOrderNumber, manufacturingCaptureFilename, manufacturingReferenceSequence } from '@/lib/manufacturing-order-number';
import { insertManufacturingOrder, nextManufacturingOrderNumber } from '@/lib/manufacturing-order-store';

const clean = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Z0-9]+/gi, ' ').trim().toUpperCase();
const asText = (value: unknown) => typeof value === 'string' || typeof value === 'number' ? String(value) : '';

async function monday(query: string, variables: Record<string, unknown>, token: string) {
  const response = await fetch('https://api.monday.com/v2', {
    method: 'POST',
    headers: { authorization: token, 'content-type': 'application/json', 'api-version': '2025-04' },
    body: JSON.stringify({ query, variables }),
  });
  const result = await response.json() as { data?: Record<string, unknown>; errors?: Array<{ message?: string }> };
  if (!response.ok || result.errors?.length) throw new Error(result.errors?.map((e) => e.message).filter(Boolean).join(', ') || `Monday respondió ${response.status}`);
  return result.data || {};
}

type MondayColumn = { id: string; title: string; type: string };
type MondayItem = { id: string; name: string; group?: { title?: string }; column_values?: Array<{ id: string; text?: string; column?: { title?: string } }> };

async function syncMonday(payload: Record<string, unknown>, imageData: string, token: string) {
  const configuredId = String((env as unknown as Record<string, string>).MONDAY_PRODUCTION_BOARD_ID || '').trim();
  const boardData = await monday(
    configuredId
      ? 'query ($ids:[ID!]!){boards(ids:$ids){id name columns{id title type} groups{id title}}}'
      : 'query {boards(limit:100, state:active){id name columns{id title type} groups{id title}}}',
    configuredId ? { ids: [configuredId] } : {}, token,
  ) as { boards?: Array<{ id: string; name: string; columns: MondayColumn[] }> };
  const boards = boardData.boards || [];
  const board = configuredId ? boards[0] : boards.find((candidate) => clean(candidate.name) === 'PRODUCCION 2027');
  if (!board) throw new Error('No se encontró el tablero “Producción 2027”. Configura MONDAY_PRODUCTION_BOARD_ID si no aparece entre los tableros recientes.');
  const page = await monday('query ($board:[ID!]!){boards(ids:$board){items_page(limit:500){items{id name group{title} column_values{id text column{title}}}}}}', { board: [board.id] }, token) as { boards?: Array<{ items_page?: { items?: MondayItem[] } }> };
  const orderNumber = asText(payload.orderNumber).trim();
  const groupItems = (page.boards?.[0]?.items_page?.items || [])
    .filter((candidate) => clean(candidate.group?.title || '') === clean(manufacturingGroup));
  const references = (candidate: MondayItem) => [candidate.name,
    ...(candidate.column_values ?? []).filter((value) => clean(value.column?.title || '') === 'OF').map((value) => value.text || ''),
  ];
  const numericReference = manufacturingReferenceSequence(orderNumber);
  const item = groupItems.find((candidate) => references(candidate).some((value) => clean(value) === clean(orderNumber)))
    ?? groupItems.find((candidate) => numericReference !== null && references(candidate)
      .some((value) => manufacturingReferenceSequence(value) === numericReference));
  if (!item) throw new Error(`No se encontró la orden ${orderNumber} en el grupo “${manufacturingGroup}”.`);

  const aliases: Record<string, string[]> = {
    article: ['ARTICULO'], garment: ['PRENDA'], customer: ['CLIENTE', 'EMPRESAS'], description: ['DESCRIPCION'],
    deliveryDate: ['FECHA ENTREGA', 'FECHA CUMPLIMIENTO'], orderNumber: ['OF'], observations: ['OBSERVACIONES'], markingNotes: ['MARCAJE'],
    mainFabricRef: ['T PRINCIPAL REF', 'TEJIDO PRINCIPAL REF'], mainFabricMaker: ['T PRINCIPAL FAB', 'TEJIDO PRINCIPAL FAB'],
    coord1Ref: ['T COORDINADO REF', 'TEJIDO COORDINADO REF'], coord1Maker: ['T COORDINADO FAB', 'TEJIDO COORDINADO FAB'],
  };
  const values: Record<string, unknown> = {};
  for (const [key, labels] of Object.entries(aliases)) {
    const raw = asText(payload[key]).trim();
    if (!raw) continue;
    const column = board.columns.find((candidate) => labels.includes(clean(candidate.title)));
    if (!column || column.type === 'formula' || column.type === 'mirror') continue;
    values[column.id] = column.type === 'date' ? { date: raw } : column.type === 'numbers'
      ? (key === 'orderNumber' ? numericReference : Number(raw)) : raw;
  }
  if (Object.keys(values).length) await monday('mutation ($board:ID!,$item:ID!,$values:JSON!){change_multiple_column_values(board_id:$board,item_id:$item,column_values:$values){id}}', { board: board.id, item: item.id, values: JSON.stringify(values) }, token);
  const updateResult = await monday('mutation ($item:ID!,$body:String!){create_update(item_id:$item,body:$body){id}}', { item: item.id, body: `Orden de fabricación ${orderNumber} generada desde Paddy Tools.` }, token) as { create_update?: { id?: string } };
  const updateId = String(updateResult.create_update?.id || '');
  if (!updateId) throw new Error('Monday no confirmó la creación de la actualización.');
  if (updateId && imageData.startsWith('data:image/png;base64,')) {
    const bytes = Uint8Array.from(atob(imageData.split(',')[1]), (char) => char.charCodeAt(0));
    const form = new FormData();
    form.append('query', 'mutation ($update:ID!,$file:File!){add_file_to_update(update_id:$update,file:$file){id}}');
    form.append('variables[update]', updateId);
    form.append('variables[file]', new Blob([bytes], { type: 'image/png' }), manufacturingCaptureFilename(orderNumber));
    const upload = await fetch('https://api.monday.com/v2/file', { method: 'POST', headers: { authorization: token, 'api-version': '2025-04' }, body: form });
    if (!upload.ok) throw new Error(`Monday guardó los campos, pero no pudo adjuntar la captura (${upload.status}).`);
    const result = await upload.json() as { data?: { add_file_to_update?: { id?: string } } };
    if (!result.data?.add_file_to_update?.id)
      throw new Error('Monday guardó los campos, pero no confirmó la subida de la captura.');
  }
  return item.id;
}

export async function GET(request: NextRequest) {
  const user = await getSessionUser(request);
  if (!user) return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
  if (!user.permissions.includes('fabricacion')) return NextResponse.json({ error: 'No tienes permiso para acceder a Orden de fabricación.' }, { status: 403 });
  if (request.nextUrl.searchParams.get('nextNumber') === '1') {
    const orderNumber = await nextManufacturingOrderNumber();
    return orderNumber
      ? NextResponse.json({ orderNumber }, { headers: { 'Cache-Control': 'private, no-store' } })
      : NextResponse.json({ error: 'Se ha agotado la numeración de órdenes de fabricación.' }, { status: 409 });
  }
  const db = getDb();
  const id = request.nextUrl.searchParams.get('id')?.trim();
  if (id) {
    const [order] = await db.select({
      payload: manufacturingOrders.payload,
      imageData: manufacturingOrders.imageData,
    }).from(manufacturingOrders).where(eq(manufacturingOrders.id, id)).limit(1);
    if (!order) return NextResponse.json({ error: 'Orden de fabricación no encontrada.' }, { status: 404 });
    return NextResponse.json({ order: { data: JSON.parse(order.payload), imageData: order.imageData } });
  }
  if (request.nextUrl.searchParams.get('summary') === '1') {
    const orders = await db.select({
      id: manufacturingOrders.id,
      orderNumber: manufacturingOrders.orderNumber,
      article: manufacturingOrders.article,
      garment: manufacturingOrders.garment,
      customer: manufacturingOrders.customer,
      createdAt: manufacturingOrders.createdAt,
    }).from(manufacturingOrders).orderBy(desc(manufacturingOrders.createdAt)).limit(250);
    return NextResponse.json({ orders });
  }
  const rows = await db.select().from(manufacturingOrders).orderBy(desc(manufacturingOrders.createdAt)).limit(250);
  return NextResponse.json({ orders: rows.map((row) => ({ ...row, data: JSON.parse(row.payload) })) });
}

export async function POST(request: NextRequest) {
  const user = await getSessionUser(request);
  if (!user) return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
  if (!user.permissions.includes('fabricacion')) return NextResponse.json({ error: 'No tienes permiso para acceder a Orden de fabricación.' }, { status: 403 });
  const body = await request.json() as { data?: Record<string, unknown>; imageData?: string; requestId?: string };
  const data = body.data || {};
  const expectedNumber = data.orderNumber;
  const article = asText(data.article).trim();
  if (!article) return NextResponse.json({ error: 'El artículo es obligatorio.' }, { status: 400 });
  const requestId = asText(body.requestId);
  if (!isManufacturingOrderNumber(expectedNumber) || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(requestId))
    return NextResponse.json({ error: 'Actualiza la página para usar la numeración automática.' }, { status: 400 });
  const imageData = asText(body.imageData);
  if (!imageData.startsWith('data:image/png;base64,'))
    return NextResponse.json({ error: 'Falta la captura PNG de la orden.' }, { status: 400 });
  const id = `OF-${requestId.toUpperCase()}`;
  let orderNumber: string | null;
  try {
    orderNumber = await insertManufacturingOrder({ id, expectedNumber, article, garment: asText(data.garment),
      customer: asText(data.customer), data, imageData, createdBy: user.email });
    if (!orderNumber) {
      const [existing] = await getDb().select({
        orderNumber: manufacturingOrders.orderNumber, mondayItemId: manufacturingOrders.mondayItemId,
      }).from(manufacturingOrders).where(and(eq(manufacturingOrders.id, id), eq(manufacturingOrders.createdBy, user.email))).limit(1);
      if (existing) return NextResponse.json({ id, ...existing, alreadySaved: true });
      const next = await nextManufacturingOrderNumber();
      return NextResponse.json({ orderNumber: next, error: next && next !== expectedNumber
        ? 'Otra orden ha utilizado ese número.'
        : 'No se pudo asignar un número de orden de fabricación.' }, { status: 409 });
    }
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'No se pudo guardar la orden.' }, { status: 502 });
  }
  try {
    const token = String((env as unknown as Record<string, string>).MONDAY_API_TOKEN || '');
    if (!token) throw new Error('Monday todavía no está configurado.');
    const mondayItemId = await syncMonday({ ...data, orderNumber }, imageData, token);
    await getDb().update(manufacturingOrders).set({ mondayItemId }).where(eq(manufacturingOrders.id, id));
    return NextResponse.json({ id, orderNumber, mondayItemId }, { status: 201 });
  } catch (error) {
    const mondayError = error instanceof Error ? error.message : 'No se pudo sincronizar con Monday.';
    return NextResponse.json({ id, orderNumber, mondayError }, { status: 201 });
  }
}
