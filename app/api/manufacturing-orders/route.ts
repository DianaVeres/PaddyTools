import { NextRequest, NextResponse } from 'next/server';
import { desc, eq } from 'drizzle-orm';
import { env } from 'cloudflare:workers';
import { getDb } from '@/db';
import { manufacturingGarments, manufacturingOrders } from '@/db/schema';
import { getSessionUser } from '@/lib/auth';
import { manufacturingGroup } from '@/lib/manufacturing-destination';

const clean = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Z0-9]+/gi, ' ')
    .trim()
    .toUpperCase();
const asText = (value: unknown) =>
  typeof value === 'string' || typeof value === 'number' ? String(value) : '';
const MONDAY_FABRICS_BOARD_ID = '5094340692';

async function monday(
  query: string,
  variables: Record<string, unknown>,
  token: string,
) {
  const response = await fetch('https://api.monday.com/v2', {
    method: 'POST',
    headers: {
      authorization: token,
      'content-type': 'application/json',
      'api-version': '2025-04',
    },
    body: JSON.stringify({ query, variables }),
  });
  const result = (await response.json()) as {
    data?: Record<string, unknown>;
    errors?: Array<{ message?: string }>;
  };
  if (!response.ok || result.errors?.length)
    throw new Error(
      result.errors
        ?.map((e) => e.message)
        .filter(Boolean)
        .join(', ') || `Monday respondió ${response.status}`,
    );
  return result.data || {};
}

type MondayColumn = {
  id: string;
  title: string;
  type: string;
  settings_str?: string;
};
type ProductionBoard = {
  id: string;
  name: string;
  columns: MondayColumn[];
  groups?: Array<{ id: string; title: string }>;
};
type MondayItem = {
  id: string;
  name: string;
  created_at?: string;
  group?: { title?: string };
  column_values?: Array<{
    id: string;
    text?: string;
    value?: string;
    column?: { title?: string };
  }>;
};

async function productionBoard(token: string) {
  const configuredId = String(
    (env as unknown as Record<string, string>).MONDAY_PRODUCTION_BOARD_ID || '',
  ).trim();
  const boardData = (await monday(
    configuredId
      ? 'query ($ids:[ID!]!){boards(ids:$ids){id name groups{id title} columns{id title type settings_str}}}'
      : 'query {boards(limit:100, state:active){id name groups{id title} columns{id title type settings_str}}}',
    configuredId ? { ids: [configuredId] } : {},
    token,
  )) as {
    boards?: ProductionBoard[];
  };
  const boards = boardData.boards || [];
  const board = configuredId
    ? boards[0]
    : boards.find((candidate) => clean(candidate.name) === 'PRODUCCION 2027');
  if (!board)
    throw new Error(
      'No se encontró el tablero “Producción 2027”. Configura MONDAY_PRODUCTION_BOARD_ID si no aparece entre los tableros recientes.',
    );
  return board;
}

async function productionItems(boardId: string, token: string) {
  const page = (await monday(
    'query ($board:[ID!]!){boards(ids:$board){items_page(limit:500){cursor items{id name created_at group{title} column_values{id text value column{title}}}}}}',
    { board: [boardId] },
    token,
  )) as {
    boards?: Array<{
      items_page?: { cursor?: string | null; items?: MondayItem[] };
    }>;
  };
  const firstPage = page.boards?.[0]?.items_page;
  const items = [...(firstPage?.items || [])];
  let cursor = firstPage?.cursor;
  while (cursor) {
    const next = (await monday(
      'query ($cursor:String!){next_items_page(limit:500,cursor:$cursor){cursor items{id name created_at group{title} column_values{id text value column{title}}}}}',
      { cursor },
      token,
    )) as {
      next_items_page?: { cursor?: string | null; items?: MondayItem[] };
    };
    items.push(...(next.next_items_page?.items || []));
    cursor = next.next_items_page?.cursor;
  }
  return items;
}

async function findProductionItem(orderNumber: string, token: string) {
  const board = await productionBoard(token);
  const item = (await productionItems(board.id, token)).find((candidate) => {
    if (clean(candidate.group?.title || '') !== clean(manufacturingGroup))
      return false;
    if (clean(candidate.name) === clean(orderNumber)) return true;
    return candidate.column_values?.some(
      (value) =>
        clean(value.column?.title || '') === 'OF' &&
        clean(value.text || '') === clean(orderNumber),
    );
  });
  if (!item)
    throw new Error(
      `No se encontró la orden ${orderNumber} en el grupo “${manufacturingGroup}”.`,
    );
  return { board, item };
}

const formAliases: Record<string, string[]> = {
  garment: ['PRENDA'],
  customer: ['EMPRESAS', 'CLIENTE'],
  customerOrder: ['Nº PEDIDO', 'N PEDIDO', 'NO PEDIDO'],
  description: ['DESCRIPCION'],
  markingNotes: ['MARCAJE'],
  observations: ['OBSERVACIONES'],
  mainFabricRef: ['T PRINCIPAL REF', 'TEJIDO PRINCIPAL REF'],
  mainFabricMaker: ['T PRINCIPAL FAB', 'TEJIDO PRINCIPAL FAB'],
  coord1Ref: ['T COORDINADO REF', 'TEJIDO COORDINADO REF'],
  coord1Maker: ['T COORDINADO FAB', 'TEJIDO COORDINADO FAB'],
  coord2Ref: ['T COORDINADO 2 REF', 'TEJIDO COORDINADO 2 REF'],
  coord2Maker: ['T COORDINADO 2 FAB', 'TEJIDO COORDINADO 2 FAB'],
};

const fabricAliases: Record<string, string[]> = {
  article: [
    'ARTICULO',
    'REF ARTICULO',
    'REFERENCIA ARTICULO',
    'CODIGO ARTICULO',
  ],
  garment: ['PRENDA'],
  description: ['DESCRIPCION', 'DESCRIPCION ARTICULO'],
  mainFabricRef: [
    'T PRINCIPAL REF',
    'TEJIDO PRINCIPAL REF',
    'REF TEJIDO PRINCIPAL',
    'TEJIDO PRINCIPAL',
  ],
  mainFabricMaker: [
    'T PRINCIPAL FAB',
    'TEJIDO PRINCIPAL FAB',
    'FAB TEJIDO PRINCIPAL',
    'FABRICANTE TEJIDO PRINCIPAL',
  ],
  coord1Ref: [
    'T COORDINADO REF',
    'TEJIDO COORDINADO REF',
    'REF TEJIDO COORDINADO',
    'COORDINADO 1 REF',
  ],
  coord1Maker: [
    'T COORDINADO FAB',
    'TEJIDO COORDINADO FAB',
    'FAB TEJIDO COORDINADO',
    'COORDINADO 1 FAB',
  ],
  coord2Ref: [
    'T COORDINADO 2 REF',
    'TEJIDO COORDINADO 2 REF',
    'REF TEJIDO COORDINADO 2',
    'COORDINADO 2 REF',
  ],
  coord2Maker: [
    'T COORDINADO 2 FAB',
    'TEJIDO COORDINADO 2 FAB',
    'FAB TEJIDO COORDINADO 2',
    'COORDINADO 2 FAB',
  ],
  observations: ['OBSERVACIONES'],
  markingNotes: ['MARCAJE'],
};

async function fabricMaster(token: string) {
  const result = (await monday(
    'query ($board:[ID!]!){boards(ids:$board){items_page(limit:500){items{id name column_values{id text column{title}}}}}}',
    { board: [MONDAY_FABRICS_BOARD_ID] },
    token,
  )) as { boards?: Array<{ items_page?: { items?: MondayItem[] } }> };
  return (result.boards?.[0]?.items_page?.items || [])
    .map((item) => {
      const columns = new Map(
        (item.column_values || []).map((value) => [
          clean(value.column?.title || ''),
          asText(value.text).trim(),
        ]),
      );
      const prefill: Record<string, string> = {};
      for (const [key, labels] of Object.entries(fabricAliases)) {
        prefill[key] =
          labels.map((label) => columns.get(clean(label))).find(Boolean) || '';
      }
      prefill.garment ||= item.name.trim();
      return { id: item.id, garment: prefill.garment, prefill };
    })
    .filter((record) => record.garment)
    .sort((a, b) => a.garment.localeCompare(b.garment, 'es'));
}

function nextManufacturingNumber(items: MondayItem[]) {
  const used = items.flatMap((item) => [
    item.name,
    ...(item.column_values || [])
      .filter((value) => clean(value.column?.title || '') === 'OF')
      .map((value) => value.text || ''),
  ]);
  const maximum = used.reduce((max, value) => {
    const match = String(value)
      .trim()
      .match(/^OF\s*0*(\d+)$/i);
    return match ? Math.max(max, Number(match[1])) : max;
  }, 0);
  return `OF${String(maximum + 1).padStart(4, '0')}`;
}

async function manufacturingOptions(token: string) {
  const board = await productionBoard(token);
  const productionBoardItems = await productionItems(board.id, token);
  let fabrics: Awaited<ReturnType<typeof fabricMaster>> = [];
  let fabricsError = '';
  try {
    fabrics = await fabricMaster(token);
  } catch (error) {
    fabricsError =
      error instanceof Error
        ? error.message
        : 'No se pudo consultar Maestro Tejidos.';
  }
  const items = productionBoardItems.filter(
    (item) => clean(item.group?.title || '') === clean(manufacturingGroup),
  );
  const options: Record<string, string[]> = {
    article: [...new Set(items.map((item) => item.name).filter(Boolean))],
  };
  for (const [key, labels] of Object.entries(formAliases)) {
    const accepted = labels.map(clean);
    options[key] = [
      ...new Set(
        items.flatMap((item) =>
          (item.column_values || [])
            .filter((value) =>
              accepted.includes(clean(value.column?.title || '')),
            )
            .map((value) => asText(value.text).trim())
            .filter(Boolean),
        ),
      ),
    ].sort((a, b) => a.localeCompare(b, 'es'));
  }
  options.references = [
    ...new Set([
      ...(options.mainFabricRef || []),
      ...(options.coord1Ref || []),
      ...(options.coord2Ref || []),
    ]),
  ];
  options.garment = [...new Set(fabrics.map((record) => record.garment))];
  for (const key of Object.keys(fabricAliases)) {
    if (key === 'garment') continue;
    options[key] = [
      ...new Set(fabrics.map((record) => record.prefill[key]).filter(Boolean)),
    ].sort((a, b) => a.localeCompare(b, 'es'));
  }
  options.references = [
    ...new Set([
      ...(options.mainFabricRef || []),
      ...(options.coord1Ref || []),
      ...(options.coord2Ref || []),
    ]),
  ];
  return {
    orderNumber: nextManufacturingNumber(items),
    options,
    fabrics,
    fabricsError,
  };
}

async function localManufacturingOptions() {
  const [garments, orders] = await Promise.all([
    getDb()
      .select()
      .from(manufacturingGarments)
      .where(eq(manufacturingGarments.active, true)),
    getDb()
      .select({ orderNumber: manufacturingOrders.orderNumber })
      .from(manufacturingOrders),
  ]);
  const orderNumber = nextManufacturingNumber(
    orders.map((order, index) => ({
      id: String(index),
      name: order.orderNumber,
    })),
  );
  const fabrics = garments.map((row) => ({
    id: row.id,
    garment: row.garment,
    prefill: {
      article: row.article,
      garment: row.garment,
      description: row.description,
      mainFabricRef: row.mainFabricRef,
      mainFabricMaker: row.mainFabricMaker,
      coord1Ref: row.coord1Ref,
      coord1Maker: row.coord1Maker,
      coord2Ref: row.coord2Ref,
      coord2Maker: row.coord2Maker,
      observations: row.observations,
      markingNotes: row.markingNotes,
    },
  }));
  const options: Record<string, string[]> = {};
  for (const key of Object.keys(fabricAliases)) {
    options[key] = [
      ...new Set(
        fabrics
          .map((record) => record.prefill[key as keyof typeof record.prefill])
          .filter(Boolean),
      ),
    ].sort((a, b) => a.localeCompare(b, 'es'));
  }
  options.garment = garments
    .map((row) => row.garment)
    .sort((a, b) => a.localeCompare(b, 'es'));
  options.references = [
    ...new Set([
      ...(options.mainFabricRef || []),
      ...(options.coord1Ref || []),
      ...(options.coord2Ref || []),
    ]),
  ];
  return { orderNumber, options, fabrics };
}

function manufacturingPrefill(item: MondayItem) {
  const columns = new Map(
    (item.column_values || []).map((value) => [
      clean(value.column?.title || ''),
      asText(value.text).trim(),
    ]),
  );
  const first = (...labels: string[]) =>
    labels.map((label) => columns.get(clean(label))).find(Boolean) || '';
  const dateValue = first('FECHA ETRADA EN MONDAY', 'FECHA ENTRADA EN MONDAY');
  const dateParts = dateValue.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})$/);
  const creationDate = dateParts
    ? `${dateParts[3]}-${dateParts[2].padStart(2, '0')}-${dateParts[1].padStart(2, '0')}`
    : dateValue.slice(0, 10);
  return {
    article: first('ELEMENTO'),
    orderNumber: first('OF') || item.name,
    customer: first('EMPRESAS'),
    customerOrder: first('Nº PEDIDO', 'N PEDIDO', 'NO PEDIDO'),
    garment: first('PRENDA'),
    creationDate: creationDate || item.created_at?.slice(0, 10) || '',
  };
}

async function syncMonday(
  payload: Record<string, unknown>,
  imageData: string,
  token: string,
) {
  const orderNumber = asText(payload.orderNumber).trim();
  const board = await productionBoard(token);

  const aliases: Record<string, string[]> = {
    ...formAliases,
    orderNumber: ['OF'],
    creationDate: ['FECHA ETRADA EN MONDAY', 'FECHA ENTRADA EN MONDAY'],
  };
  const allItems = await productionItems(board.id, token);
  const values: Record<string, unknown> = {};
  for (const [key, labels] of Object.entries(aliases)) {
    const raw = asText(payload[key]).trim();
    if (!raw) continue;
    const column = board.columns.find((candidate) =>
      labels.includes(clean(candidate.title)),
    );
    if (!column || column.type === 'formula' || column.type === 'mirror')
      continue;
    if (column.type === 'board_relation' || column.type === 'people') {
      const source = allItems
        .flatMap((candidate) => candidate.column_values || [])
        .find(
          (value) =>
            value.id === column.id &&
            asText(value.text).trim() === raw &&
            value.value,
        );
      if (source?.value) {
        try {
          values[column.id] = JSON.parse(source.value);
        } catch {
          /* Monday no devolvió un valor reutilizable. */
        }
      }
      continue;
    }
    values[column.id] =
      column.type === 'date'
        ? { date: raw }
        : column.type === 'numbers'
          ? Number(raw)
          : column.type === 'status'
            ? { label: raw }
            : column.type === 'dropdown'
              ? { labels: [raw] }
              : raw;
  }
  const existing = allItems.find((candidate) =>
    candidate.column_values?.some(
      (value) =>
        clean(value.column?.title || '') === 'OF' &&
        clean(value.text || '') === clean(orderNumber),
    ),
  );
  let item = existing;
  if (!item) {
    const group = board.groups?.find(
      (candidate) => clean(candidate.title) === clean(manufacturingGroup),
    );
    if (!group)
      throw new Error(
        `No se encontró el grupo “${manufacturingGroup}” en Monday.`,
      );
    const created = (await monday(
      'mutation ($board:ID!,$group:String!,$name:String!,$values:JSON!){create_item(board_id:$board,group_id:$group,item_name:$name,column_values:$values){id name}}',
      {
        board: board.id,
        group: group.id,
        name: asText(payload.article).trim(),
        values: JSON.stringify(values),
      },
      token,
    )) as { create_item?: MondayItem };
    if (!created.create_item?.id)
      throw new Error('Monday no confirmó la creación de la orden.');
    item = created.create_item;
  } else if (Object.keys(values).length) {
    await monday(
      'mutation ($board:ID!,$item:ID!,$values:JSON!){change_multiple_column_values(board_id:$board,item_id:$item,column_values:$values){id}}',
      { board: board.id, item: item.id, values: JSON.stringify(values) },
      token,
    );
  }
  const updateResult = (await monday(
    'mutation ($item:ID!,$body:String!){create_update(item_id:$item,body:$body){id}}',
    {
      item: item.id,
      body: `Orden de fabricación ${orderNumber} generada desde Paddy Tools.`,
    },
    token,
  )) as { create_update?: { id?: string } };
  const updateId = String(updateResult.create_update?.id || '');
  if (!updateId)
    throw new Error('Monday no confirmó la creación de la actualización.');
  if (updateId && imageData.startsWith('data:image/png;base64,')) {
    const bytes = Uint8Array.from(atob(imageData.split(',')[1]), (char) =>
      char.charCodeAt(0),
    );
    const form = new FormData();
    form.append(
      'query',
      'mutation ($update:ID!,$file:File!){add_file_to_update(update_id:$update,file:$file){id}}',
    );
    form.append('variables[update]', updateId);
    form.append(
      'variables[file]',
      new Blob([bytes], { type: 'image/png' }),
      `OF-${orderNumber}.png`,
    );
    const upload = await fetch('https://api.monday.com/v2/file', {
      method: 'POST',
      headers: { authorization: token, 'api-version': '2025-04' },
      body: form,
    });
    if (!upload.ok)
      throw new Error(
        `Monday guardó los campos, pero no pudo adjuntar la captura (${upload.status}).`,
      );
    const result = (await upload.json()) as {
      data?: { add_file_to_update?: { id?: string } };
    };
    if (!result.data?.add_file_to_update?.id)
      throw new Error(
        'Monday guardó los campos, pero no confirmó la subida de la captura.',
      );
  }
  return item.id;
}

export async function GET(request: NextRequest) {
  const user = await getSessionUser(request);
  if (!user)
    return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
  if (!user.permissions.includes('fabricacion'))
    return NextResponse.json(
      { error: 'No tienes permiso para acceder a Orden de fabricación.' },
      { status: 403 },
    );
  const mondayOrder = request.nextUrl.searchParams.get('mondayOrder')?.trim();
  if (request.nextUrl.searchParams.has('options')) {
    try {
      return NextResponse.json(await localManufacturingOptions());
    } catch (error) {
      return NextResponse.json(
        {
          error:
            error instanceof Error
              ? error.message
              : 'No se pudieron cargar las opciones de Monday.',
        },
        { status: 502 },
      );
    }
  }
  if (mondayOrder) {
    try {
      const token = String(
        (env as unknown as Record<string, string>).MONDAY_API_TOKEN || '',
      );
      if (!token) throw new Error('Monday todavía no está configurado.');
      const { item } = await findProductionItem(mondayOrder, token);
      return NextResponse.json({
        data: manufacturingPrefill(item),
        mondayItemId: item.id,
      });
    } catch (error) {
      return NextResponse.json(
        {
          error:
            error instanceof Error
              ? error.message
              : 'No se pudo cargar la orden desde Monday.',
        },
        { status: 502 },
      );
    }
  }
  const rows = await getDb()
    .select()
    .from(manufacturingOrders)
    .orderBy(desc(manufacturingOrders.createdAt))
    .limit(250);
  return NextResponse.json({
    orders: rows.map((row) => ({ ...row, data: JSON.parse(row.payload) })),
  });
}

export async function POST(request: NextRequest) {
  const user = await getSessionUser(request);
  if (!user)
    return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
  if (!user.permissions.includes('fabricacion'))
    return NextResponse.json(
      { error: 'No tienes permiso para acceder a Orden de fabricación.' },
      { status: 403 },
    );
  const body = (await request.json()) as {
    data?: Record<string, unknown>;
    imageData?: string;
  };
  const data = body.data || {};
  const orderNumber = asText(data.orderNumber).trim();
  const article = asText(data.article).trim();
  if (!orderNumber || !article)
    return NextResponse.json(
      { error: 'Nº de orden y artículo son obligatorios.' },
      { status: 400 },
    );
  const imageData = asText(body.imageData);
  const id = `OF-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
  try {
    await getDb()
      .insert(manufacturingOrders)
      .values({
        id,
        orderNumber,
        article,
        garment: asText(data.garment),
        customer: asText(data.customer),
        payload: JSON.stringify(data),
        imageData,
        createdBy: user.email,
        createdAt: new Date(),
      });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : 'No se pudo guardar la orden.',
      },
      { status: 502 },
    );
  }
  try {
    const token = String(
      (env as unknown as Record<string, string>).MONDAY_API_TOKEN || '',
    );
    if (!token) throw new Error('Monday todavía no está configurado.');
    const mondayItemId = await syncMonday(data, imageData, token);
    await getDb()
      .update(manufacturingOrders)
      .set({ mondayItemId })
      .where(eq(manufacturingOrders.id, id));
    return NextResponse.json({ id, mondayItemId }, { status: 201 });
  } catch (error) {
    const mondayError =
      error instanceof Error
        ? error.message
        : 'No se pudo sincronizar con Monday.';
    return NextResponse.json({ id, mondayError }, { status: 201 });
  }
}
