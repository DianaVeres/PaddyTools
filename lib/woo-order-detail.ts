import { preparationSchool } from '@/lib/woo-order-preparation';
import { wooFetch, wooRoot } from '@/lib/woocommerce';

type WooLine = {
  id: number;
  name: string;
  sku: string;
  quantity: number;
  total: string;
  meta_data?: Array<{
    key: string;
    display_key?: string;
    value: unknown;
    display_value?: string;
  }>;
};

type WooOrder = {
  id: number;
  number: string;
  status: string;
  currency_symbol?: string;
  total: string;
  date_created: string;
  date_modified: string;
  payment_method_title?: string;
  transaction_id?: string;
  billing: WooAddress & { email?: string; phone?: string };
  shipping: WooAddress;
  line_items: WooLine[];
  shipping_lines?: Array<{ method_title?: string; total?: string }>;
  meta_data?: Array<{ id?: number; key: string; value: unknown }>;
};

type WooAddress = {
  first_name?: string;
  last_name?: string;
  address_1?: string;
  address_2?: string;
  postcode?: string;
  city?: string;
  state?: string;
  country?: string;
};

type WooOrderNote = {
  id: number;
  author?: string;
  date_created?: string;
  note?: string;
  customer_note?: boolean;
};

export const wooStatusLabels: Record<string, string> = {
  pending: 'Pendiente de pago',
  processing: 'Procesando',
  'on-hold': 'En espera',
  completed: 'Completado',
  cancelled: 'Cancelado',
  refunded: 'Reembolsado',
  failed: 'Fallido',
  trash: 'Papelera',
};

const clean = (value: unknown) =>
  String(value ?? '')
    .replace(/<[^>]*>/g, '')
    .trim();

const checkedValue = (value: unknown) =>
  ['1', 'true', 'yes', 'si', 'sí', 'on'].includes(
    String(value ?? '')
      .trim()
      .toLowerCase(),
  );

function returnAttendedMeta(order: Pick<WooOrder, 'meta_data'>) {
  return order.meta_data?.find((meta) => {
    const key = meta.key
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
    return key.includes('devolucion') && key.includes('atendida');
  });
}

const fetchEditableWooOrder = (orderId: number, config: Record<string, string>) =>
  wooFetch(`orders/${orderId}?context=edit&_=${Date.now()}`, config);

type WooReturnOrder = Pick<WooOrder, 'id' | 'billing' | 'date_created' | 'meta_data'>;

function formatWooReturnDetails(order: WooReturnOrder) {
  return {
    customer: clean(`${order.billing?.first_name ?? ''} ${order.billing?.last_name ?? ''}`),
    date: clean(order.date_created).slice(0, 10),
    attended: checkedValue(returnAttendedMeta(order)?.value),
  };
}

export async function loadWooReturnDetails(orderId: number, config: Record<string, string>) {
  const response = await fetchEditableWooOrder(orderId, config);
  if (!response.ok) throw new Error(`WooCommerce respondió ${response.status}.`);
  const order = await response.json() as WooReturnOrder;
  if (Number(order.id) !== orderId) throw new Error('No coincide el pedido de WooCommerce.');
  return formatWooReturnDetails(order);
}

export async function loadWooReturnDetailsBatch(orderIds: number[], config: Record<string, string>) {
  const params = new URLSearchParams({
    include: orderIds.join(','),
    per_page: String(orderIds.length),
    context: 'edit',
    _fields: 'id,billing.first_name,billing.last_name,date_created,meta_data',
    _: String(Date.now()),
  });
  const response = await wooFetch(`orders?${params}`, config);
  if (!response.ok) throw new Error(`WooCommerce respondió ${response.status}.`);
  const orders = await response.json() as WooReturnOrder[];
  const requested = new Set(orderIds);
  const details = new Map<number, ReturnType<typeof formatWooReturnDetails>>();
  for (const order of orders) {
    const id = Number(order.id);
    if (requested.has(id) && order.billing && typeof order.date_created === 'string' && Array.isArray(order.meta_data)) {
      details.set(id, formatWooReturnDetails(order));
    }
  }
  return details;
}

// Solo se consideran nombres y metadatos identificados como colegio.
export function wooOrderSchoolCandidates(order: WooOrder) {
  const candidates: string[] = [];
  const add = (value: unknown) => {
    if (typeof value === 'string' || typeof value === 'number') {
      const candidate = clean(value);
      if (candidate) candidates.push(candidate);
    }
  };
  for (const item of order.line_items || []) {
    add(item.name);
    for (const meta of item.meta_data || []) {
      const label = `${meta.key} ${meta.display_key ?? ''}`;
      if (/colegio|college|school|centro|recogida|uniforme/i.test(label)) {
        add(meta.display_value);
        add(meta.value);
      }
    }
  }
  for (const meta of order.meta_data || []) {
    if (/colegio|college|school|centro|recogida|uniforme/i.test(meta.key))
      add(meta.value);
  }
  for (const line of order.shipping_lines || []) add(line.method_title);
  return [...new Set(candidates)];
}

export async function loadWooOrderDetail(
  exactNumber: string,
  config: Record<string, string>,
  options: { summaryOnly?: boolean; exactMatch?: boolean } = {},
) {
  let order: WooOrder | undefined;
  if (/^\d+$/.test(exactNumber)) {
    const direct = await wooFetch(`orders/${exactNumber}`, config);
    if (direct.ok) order = (await direct.json()) as WooOrder;
    else if (direct.status !== 404)
      throw new Error(`WooCommerce respondió ${direct.status}`);
  }
  if (!order) {
    const search = await wooFetch(
      `orders?search=${encodeURIComponent(exactNumber)}&per_page=20`,
      config,
    );
    if (!search.ok) throw new Error(`WooCommerce respondió ${search.status}`);
    const matches = (await search.json()) as WooOrder[];
    order =
      matches.find((item) => String(item.number).toUpperCase() === exactNumber) ?? (options.exactMatch ? undefined : matches[0]);
  }
  if (!order) return null;

  // PackingList solo necesita cliente, fecha y colegio. Evitamos solicitar de
  // nuevo el pedido completo y sus notas para no sobrecargar WooCommerce al
  // generar listas con muchas referencias.
  if (options.summaryOnly && !options.exactMatch) return formatWooOrderDetail(order, [], config);
  if (options.summaryOnly) {
    const response = await fetchEditableWooOrder(order.id, config);
    if (!response.ok) throw new Error(`WooCommerce respondió ${response.status}`);
    return formatWooOrderDetail((await response.json()) as WooOrder, [], config);
  }

  // La colección puede omitir metadatos protegidos. La lectura completa con
  // context=edit mantiene sincronizado el check de devolución atendida.
  const [detailResponse, notesResponse] = await Promise.all([
    fetchEditableWooOrder(order.id, config),
    wooFetch(`orders/${order.id}/notes?per_page=100`, config),
  ]);
  if (detailResponse.ok) order = (await detailResponse.json()) as WooOrder;
  const notes = notesResponse.ok
    ? ((await notesResponse.json()) as WooOrderNote[])
    : [];
  return formatWooOrderDetail(order, notes, config);
}

export function formatWooOrderDetail(
  order: WooOrder,
  notes: WooOrderNote[],
  config: Record<string, string>,
) {
  const address = order.shipping?.address_1 ? order.shipping : order.billing;
  const currency = order.currency_symbol || '€';
  return {
    id: order.id,
    number: order.number,
    status: order.status,
    statusLabel: wooStatusLabels[order.status] ?? order.status,
    dateCreated: order.date_created,
    dateModified: order.date_modified,
    total: `${order.total} ${currency}`,
    payment: order.payment_method_title || 'No indicado',
    transactionId: order.transaction_id || '',
    returnAttended: checkedValue(returnAttendedMeta(order)?.value),
    customer: {
      name: clean(
        `${order.billing.first_name ?? ''} ${order.billing.last_name ?? ''}`,
      ),
      phone: clean(order.billing.phone),
      email: clean(order.billing.email),
      address: clean(
        [
          address.address_1,
          address.address_2,
          address.postcode,
          address.city,
          address.state,
          address.country,
        ]
          .filter(Boolean)
          .join(' · '),
      ),
    },
    school: preparationSchool(order),
    schoolCandidates: wooOrderSchoolCandidates(order),
    shippingMethod:
      order.shipping_lines
        ?.map((line) => clean(line.method_title))
        .filter(Boolean)
        .join(', ') || 'No indicado',
    items: order.line_items.map((item) => {
      const size = item.meta_data?.find((meta) =>
        /talla|size/i.test(`${meta.key} ${meta.display_key ?? ''}`),
      );
      return {
        id: item.id,
        name: clean(item.name),
        sku: clean(item.sku) || 'Sin SKU',
        quantity: item.quantity,
        size: clean(size?.display_value ?? size?.value) || '—',
        total: `${item.total} ${currency}`,
      };
    }),
    wooUrl: `${wooRoot(config)}/wp-admin/post.php?post=${order.id}&action=edit`,
    movements: notes.map((note) => ({
      id: note.id,
      author: clean(note.author) || 'WooCommerce',
      date: note.date_created || '',
      text: clean(note.note),
      customerVisible: Boolean(note.customer_note),
    })),
  };
}
