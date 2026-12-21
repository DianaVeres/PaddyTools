import { searchDigits, wooSearchVariants } from '@/lib/global-search';
import { wooFetch } from '@/lib/woocommerce';

export type SearchableWooOrder = {
  id: number;
  number: string;
  status: string;
  currency_symbol?: string;
  total: string;
  date_created: string;
  billing: {
    first_name?: string;
    last_name?: string;
    email?: string;
    phone?: string;
  };
};

type WooCustomer = { id: number };

const orderListParams = 'status=any&per_page=100&orderby=date&order=desc'
  + '&_fields=id,number,status,currency_symbol,total,date_created,billing.first_name,billing.last_name,billing.email,billing.phone';
const fallbackPageLimit = 100;
const fallbackBatchSize = 10;

const clean = (value: unknown) =>
  String(value ?? '')
    .replace(/<[^>]*>/g, '')
    .trim();

const folded = (value: unknown) =>
  clean(value)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

async function readList<T>(path: string, config: Record<string, string>) {
  const response = await wooFetch(path, config);
  return response.ok ? ((await response.json()) as T[]) : [];
}

export function wooCustomerSearchMatch(
  order: SearchableWooOrder,
  statusLabels: Record<string, string>,
) {
  const currency = order.currency_symbol || '€';
  return {
    id: order.id,
    number: order.number,
    customerName: clean(
      `${order.billing.first_name ?? ''} ${order.billing.last_name ?? ''}`,
    ),
    phone: clean(order.billing.phone),
    email: clean(order.billing.email),
    dateCreated: order.date_created,
    total: `${order.total} ${currency}`,
    statusLabel: statusLabels[order.status] ?? order.status,
  };
}

export async function searchWooOrdersByCustomer(
  query: string,
  config: Record<string, string>,
  statusLabels: Record<string, string>,
) {
  const phoneQuery = searchDigits(query);
  const words = query.split(/\s+/).filter((word) => word.length >= 3);
  const variants = wooSearchVariants(query);
  const [orderGroups, customerGroups] = await Promise.all([
    Promise.all(
      variants.map((value) =>
        readList<SearchableWooOrder>(
          `orders?search=${encodeURIComponent(value)}&${orderListParams}`,
          config,
        ),
      ),
    ),
    Promise.all(
      variants.map((value) =>
        readList<WooCustomer>(
          `customers?search=${encodeURIComponent(value)}&per_page=100&_fields=id`,
          config,
        ),
      ),
    ),
  ]);
  const customers = [
    ...new Map(
      customerGroups.flat().map((customer) => [customer.id, customer]),
    ).values(),
  ];
  const customerOrders = await Promise.all(
    customers.map((customer) =>
      readList<SearchableWooOrder>(
        `orders?customer=${customer.id}&${orderListParams}`,
        config,
      ),
    ),
  );
  const orders = [
    ...new Map(
      orderGroups
        .flat()
        .concat(customerOrders.flat())
        .map((order) => [order.id, order]),
    ).values(),
  ];
  const textQuery = folded(query);
  const textWords = words.map(folded);
  const matchesQuery = (order: SearchableWooOrder) => {
    const phone = searchDigits(order.billing.phone);
    if (phoneQuery.length >= 5)
      return (
        Boolean(phone) &&
        (phone.includes(phoneQuery) || phoneQuery.includes(phone))
      );
    const customer = folded(
      `${order.billing.first_name ?? ''} ${order.billing.last_name ?? ''} ${order.billing.email ?? ''}`,
    );
    return (
      customer.includes(textQuery) ||
      textWords.every((word) => customer.includes(word))
    );
  };
  let matches = orders.filter(matchesQuery);
  // HPOS puede no indexar el nombre o el teléfono, y también puede devolver
  // candidatos parciales que después no coincidan con la facturación. Cuando
  // no hay ninguna coincidencia válida, recorremos los pedidos por bloques
  // hasta encontrarla. El límite evita una consulta sin fin si WooCommerce
  // devuelve una cabecera de paginación incorrecta.
  if (!matches.length) {
    const first = await wooFetch(`orders?${orderListParams}&page=1`, config);
    const firstOrders = first.ok ? (await first.json()) as SearchableWooOrder[] : [];
    matches = firstOrders.filter(matchesQuery);
    const totalPages = first.headers.get('x-wp-totalpages');
    const reported = Number(totalPages);
    const pageCount = first.ok && totalPages && Number.isSafeInteger(reported) && reported >= 0
      ? Math.max(1, Math.min(reported, fallbackPageLimit))
      : fallbackPageLimit;

    for (
      let firstPage = 2;
      !matches.length && firstPage <= pageCount;
      firstPage += fallbackBatchSize
    ) {
      const lastPage = Math.min(
        firstPage + fallbackBatchSize - 1,
        pageCount,
      );
      const pages = await Promise.all(
        Array.from(
          { length: lastPage - firstPage + 1 },
          (_, index) => firstPage + index,
        ).map((page) =>
          readList<SearchableWooOrder>(
            `orders?${orderListParams}&page=${page}`,
            config,
          ),
        ),
      );
      matches = pages.flat().filter(matchesQuery);
    }
  }
  return matches.map((order) => wooCustomerSearchMatch(order, statusLabels));
}
