import { preparationRoute, wooStatusSlugByName } from './order-preparation-routing';
import { acceptedPaymentStatusSlug } from './woo-initial-status-count';
import { wooFetch, wooResponseJson } from './woocommerce';

type WooStatus = { slug?: string; name?: string };
type WooPreparationLine = {
  id: number;
  name?: string;
  sku?: string;
  quantity?: number;
  meta_data?: Array<{
    key?: string;
    display_key?: string;
    value?: unknown;
    display_value?: string;
  }>;
};
type WooPreparationOrder = {
  id: number;
  number?: string;
  status?: string;
  date_created?: string;
  total?: string;
  currency_symbol?: string;
  billing?: {
    first_name?: string;
    last_name?: string;
    phone?: string;
    email?: string;
  };
  meta_data?: Array<{ key?: string; value?: unknown }>;
  line_items?: WooPreparationLine[];
  shipping_lines?: Array<{ method_title?: string }>;
};

const clean = (value: unknown) =>
  String(value ?? '')
    .replace(/<[^>]*>/g, '')
    .trim();

export function preparationSchool(order: WooPreparationOrder) {
  const values = [
    ...(order.meta_data || []).map((meta) => ({
      label: meta.key || '',
      value: meta.value,
    })),
    ...(order.line_items || []).flatMap((item) =>
      (item.meta_data || []).map((meta) => ({
        label: `${meta.key || ''} ${meta.display_key || ''}`,
        value: meta.display_value ?? meta.value,
      })),
    ),
  ];
  const metadataSchool = values
    .filter((entry) => /colegio|college|school|centro/i.test(entry.label))
    .map((entry) => clean(entry.value))
    .find((value) => /\p{L}/u.test(value) && value !== '[object Object]');
  if (metadataSchool) return metadataSchool;
  const shippingMethod = preparationShippingMethod(order);
  if (preparationRoute(shippingMethod, false).treatment !== 'school-ready') return '';
  const schoolMatch = shippingMethod.match(/^(?:v[ií]a\s+)?env[ií]o\s+(?:gratuito\s+)?(?:a|al)\s+(.+)$/i);
  const destination = clean(schoolMatch?.[1]);
  return /\p{L}/u.test(destination) ? destination : '';
}

function preparationShippingMethod(order: WooPreparationOrder) {
  return (order.shipping_lines || [])
    .map((line) => clean(line.method_title))
    .filter(Boolean)
    .join(' · ');
}

function formatOrder(order: WooPreparationOrder) {
  return {
    id: order.id,
    number: clean(order.number),
    status: clean(order.status).replace(/^wc-/, ''),
    customer: clean(
      `${order.billing?.first_name || ''} ${order.billing?.last_name || ''}`,
    ),
    phone: clean(order.billing?.phone),
    customerEmail: clean(order.billing?.email),
    school: preparationSchool(order),
    dateCreated: clean(order.date_created),
    total: `${clean(order.total)} ${clean(order.currency_symbol) || '€'}`,
    shippingMethod: preparationShippingMethod(order),
    items: (order.line_items || []).map((item) => {
      const size = item.meta_data?.find((meta) =>
        /talla|size/i.test(`${meta.key || ''} ${meta.display_key || ''}`),
      );
      return {
        id: item.id,
        name: clean(item.name),
        sku: clean(item.sku) || 'Sin SKU',
        quantity: Math.max(0, Number(item.quantity) || 0),
        size: clean(size?.display_value ?? size?.value) || '—',
      };
    }),
  };
}

export async function loadPreparationOrder(
  orderId: number,
  config: Record<string, string>,
) {
  const response = await wooFetch(`orders/${orderId}?context=edit`, config);
  const order = await wooResponseJson<
    WooPreparationOrder & { message?: string }
  >(response);
  if (!response.ok)
    throw new Error(
      order.message || `WooCommerce respondió ${response.status}.`,
    );
  return formatOrder(order);
}

export async function loadPreparationStatuses(
  config: Record<string, string>,
  { allowServerErrorFallback = false } = {},
) {
  const totalsResponse = await wooFetch('reports/orders/totals', config);
  if (allowServerErrorFallback && totalsResponse.status >= 500) return [];
  if (!totalsResponse.ok)
    throw new Error(
      `No se pudieron consultar los estados de WooCommerce (${totalsResponse.status}).`,
    );
  return wooResponseJson<WooStatus[]>(totalsResponse);
}

export async function loadAcceptedPaymentOrders(config: Record<string, string>, statuses?: WooStatus[]) {
  const availableStatuses = statuses ?? await loadPreparationStatuses(config, { allowServerErrorFallback: true });
  return loadOrdersWithPreparationStatus(acceptedPaymentStatusSlug(availableStatuses), config);
}

export async function loadStorePickupOrders(config: Record<string, string>, statuses: WooStatus[]) {
  const status = wooStatusSlugByName(statuses, 'Disponible para recogida en tienda');
  if (!status) throw new Error('No se encontró el estado Disponible en tienda en WooCommerce.');
  return (await loadOrdersWithPreparationStatus(status, config)).orders;
}

async function loadOrdersWithPreparationStatus(status: string, config: Record<string, string>) {
  let path = `orders?status=${encodeURIComponent(status)}&per_page=100&orderby=date&order=asc`;
  let filterStatusLocally = false;
  let firstResponse = await wooFetch(`${path}&page=1`, config);
  if (firstResponse.status >= 500) {
    const after = new Date(Date.now() - 366 * 24 * 60 * 60 * 1000).toISOString();
    path = `orders?status=any&after=${encodeURIComponent(after)}&per_page=100&orderby=date&order=asc`;
    filterStatusLocally = true;
    firstResponse = await wooFetch(`${path}&page=1`, config);
  }
  if (!firstResponse.ok)
    throw new Error(
      `WooCommerce no pudo cargar los pedidos (${firstResponse.status}).`,
    );
  const firstPage = await wooResponseJson<WooPreparationOrder[]>(firstResponse);
  const totalPages = Math.max(
    1,
    Number(firstResponse.headers.get('x-wp-totalpages')) || 1,
  );
  const remainingPages = await Promise.all(
    Array.from({ length: Math.max(0, totalPages - 1) }, async (_, index) => {
      const page = index + 2;
      const response = await wooFetch(`${path}&page=${page}`, config);
      if (!response.ok)
        throw new Error(
          `WooCommerce no pudo cargar la página ${page} (${response.status}).`,
        );
      return wooResponseJson<WooPreparationOrder[]>(response);
    }),
  );
  const orders = [...firstPage, ...remainingPages.flat()]
    .map(formatOrder)
    .filter((order) => !filterStatusLocally || order.status === status);
  return { status, total: orders.length, orders };
}
