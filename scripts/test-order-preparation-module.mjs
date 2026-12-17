import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { barcodesForPreparationItem, findPreparationItemByBarcode, indexPreparationBarcodes, indexPreparationCatalog } from '../lib/order-preparation-catalog.ts';

const root = resolve(import.meta.dirname, '..');
const read = (path) => readFileSync(resolve(root, path), 'utf8');
const header = read('components/dashboard/dashboard-header.tsx');
const home = read('app/page.tsx');
const page = read('app/preparar-pedidos/page.tsx');
const products = read('components/order-preparation/preparation-products.tsx');
const route = read('app/api/order-preparation/route.ts');
const woo = read('lib/woo-order-preparation.ts');
const catalog = read('lib/order-preparation-catalog.ts');
const prefill = read('lib/reservation-prefill.ts');
const camera = read('components/order-preparation/barcode-camera-scanner.tsx');
const schema = read('db/schema.ts');
const completionMigration = read(
  'drizzle/0014_order_preparation_completions.sql',
);
const routingMigration = read('drizzle/0015_order_preparation_routing.sql');
const shippingMigration = read('drizzle/0016_order_preparation_shipping.sql');
const reservationMessageMigration = read(
  'drizzle/0017_order_preparation_reservation_message.sql',
);
const messageDialog = read('components/dashboard/customer-message-dialog.tsx');

assert.ok(
  header.includes('<DashboardModuleLink') &&
    read('components/dashboard/dashboard-module-links.tsx').includes("href: '/preparar-pedidos'"),
  'falta el acceso a Preparar pedidos',
);
assert.ok(
  header.indexOf('<DashboardModuleLink') > header.indexOf('<BarChart3 /> KPIs'),
  'Preparar pedidos debe seguir junto a KPIs en el menú móvil',
);
assert.ok(
  home.includes('<GlobalSearchPanel') &&
    read('components/dashboard/global-search-panel.tsx').includes('<DashboardModuleLink'),
  'la portada no muestra el acceso de ordenador',
);
assert.ok(
  page.includes('Filtra o escanea el número del pedido'),
  'falta la pantalla de preparación',
);
assert.ok(
  page.indexOf('order-preparation-search') <
    page.indexOf('order-preparation-shell'),
  'el buscador debe ocupar la cabecera compacta',
);
assert.ok(
  page.includes('fetchSessionUser'),
  'la pantalla debe exigir una sesión de PaddyTools',
);
assert.ok(
  page.includes('kpi-timer-slot'),
  'el contador debe mantenerse visible',
);
assert.ok(
  page.includes("fetch('/api/order-preparation'"),
  'la pantalla debe cargar los pedidos automáticamente',
);
assert.ok(
  page.includes('Abrir pedido'),
  'cada pedido debe abrir su ficha individual',
);
assert.ok(
  page.includes('Volver al listado'),
  'la ficha individual debe volver al listado',
);
assert.ok(
  page.includes('preparation-order-detail'),
  'los productos deben mostrarse en una vista individual',
);
assert.ok(
  page.includes('PRODUCTO ERRONEO'),
  'debe avisar si el producto no pertenece al pedido',
);
assert.ok(
  products.includes("event.key !== 'Enter' && event.key !== 'Tab'"),
  'la PDA debe admitir Enter y Tab',
);
assert.ok(
  products.includes("remaining === 0 ? 'complete' : 'incomplete'"),
  'debe distinguir productos completos e incompletos',
);
assert.ok(
  page.includes('localStorage.setItem'),
  'el conteo debe sobrevivir a una recarga en la PDA',
);
assert.ok(
  page.includes('Generar reserva'),
  'debe poder reservar las unidades que falten',
);
assert.ok(
  page.includes('reservationPrefillStorageKey'),
  'debe transferir los datos al formulario oficial',
);
assert.ok(
  page.includes('reservationSize(item.size)') &&
    page.includes('/preparar-pedidos?order=') &&
    page.includes('articleName: item.name'),
  'la reserva debe normalizar la talla y volver al pedido de origen',
);
assert.ok(
  page.includes("'preparacion'"),
  'debe iniciar la medición automática de preparación',
);
assert.ok(
  page.includes('completeAutomaticWork(PREPARATION_TIMER_KEY'),
  'debe cerrar la medición al finalizar el pedido',
);
assert.ok(
  page.includes('Finalizar pedido'),
  'falta el botón para finalizar el pedido',
);
assert.ok(
  products.includes('onChange(prepared + 1)') &&
    products.includes('onChange(prepared - 1)'),
  'debe permitir sumar y restar manualmente unidades preparadas',
);
assert.ok(
  products.includes('Sumar una unidad de') && products.includes('Restar una unidad de'),
  'los controles manuales deben ser accesibles',
);
assert.ok(
  page.includes('Gestionar envío') &&
    page.includes('markShippingSent') &&
    page.includes('Escanea primero el número de seguimiento'),
  'los envíos a domicilio deben pedir seguimiento antes de marcarlos enviados',
);
assert.ok(
  page.includes('Volver a abrir') &&
    page.includes('reopenPreparedOrder') &&
    page.includes("method: 'DELETE'"),
  'los pedidos preparados deben poder volver a abrirse',
);
assert.ok(
  page.includes('Avisar reserva') &&
    page.includes('openReservationNotice') &&
    page.includes('reservationSummary'),
  'los pedidos preparados con reserva deben generar su aviso con el artículo pendiente',
);
assert.ok(
  page.includes('Gestionar envío y reserva') &&
    page.includes("order.treatment === 'manual-home-reservation'") &&
    page.includes("shippingDraft?.delivery === 'domicilio'"),
  'los pedidos con reserva y envío deben conservar seguimiento y cambio a Enviado',
);
assert.ok(
  messageDialog.includes('Marcar enviado') &&
    messageDialog.includes('onMarkSent'),
  'el aviso al cliente debe permitir confirmar el cambio a Enviado',
);
assert.ok(
  products.includes('<small>preparadas</small>'),
  'el conteo debe representar unidades preparadas, escaneadas o manuales',
);
assert.ok(
  page.includes("method: 'POST'") && page.includes('preparedToday.map'),
  'los pedidos finalizados deben guardarse y aparecer en Preparados',
);
assert.ok(products.includes('Escanear con cámara'), 'falta el lector para móviles');
assert.ok(
  camera.includes('BrowserMultiFormatReader'),
  'la cámara debe leer códigos de barras, no solo QR',
);
assert.ok(
  camera.includes("facingMode: { ideal: 'environment' }"),
  'debe abrir la cámara trasera del móvil',
);
assert.ok(
  home.includes("initialParams.get('createReservation')"),
  'la portada debe abrir la reserva prerrellenada',
);
assert.ok(
  prefill.includes('reservationArticleIdForCode'),
  'el artículo debe asociarse por su código',
);
assert.ok(
  route.includes('getSessionUser(request)'),
  'la API debe exigir sesión',
);
assert.ok(
  route.includes('inventoryCatalog'),
  'la API debe asociar los códigos del catálogo STM',
);
assert.ok(
  route.includes('orderPreparationCompletions') &&
    route.includes('!completedIds.has(order.id)'),
  'los pedidos finalizados deben quedar fuera de pendientes',
);
assert.ok(
  route.includes('lookupMondayRecords') &&
    route.includes("method: 'PUT'") &&
    route.includes('preparationRoute'),
  'al finalizar debe comprobar reservas y enrutar el estado en WooCommerce',
);
assert.ok(
  schema.includes('orderPreparationCompletions') &&
    completionMigration.includes('order_preparation_completions') &&
    routingMigration.includes('shipping_method') &&
    routingMigration.includes('treatment') &&
    shippingMigration.includes('tracking_number') &&
    shippingMigration.includes('customer_email') &&
    reservationMessageMigration.includes('reservation_summary'),
  'falta el almacenamiento persistente de pedidos preparados',
);
assert.ok(
  route.includes('pendingReservations') &&
    route.includes('reservationSummary') &&
    route.includes('record.articleDescription'),
  'al finalizar debe guardar el detalle de los artículos pendientes en reserva',
);
assert.ok(
  messageDialog.includes('Pedido con reserva pendiente'),
  'el formulario debe permitir seleccionar el aviso de reserva pendiente',
);
assert.ok(
  route.includes("wooStatusSlugByName(statuses, 'Enviado')") &&
    route.includes("treatment: 'sent'") &&
    route.includes('trackingNumber') &&
    route.includes("'manual-home-reservation'"),
  'la API debe cambiar a Enviado y conservar el seguimiento',
);
assert.ok(
  route.includes('acceptedPaymentStatusSlug(statuses)') &&
    route.includes('.delete(orderPreparationCompletions)'),
  'reabrir debe restaurar Pago aceptado y retirar el pedido de preparados',
);
assert.ok(
  catalog.includes('barcodesForPreparationItem'),
  'la asociación de códigos debe estar en un módulo propio',
);
assert.ok(
  catalog.includes('exactColorRows'),
  'debe priorizar el color exacto antes de aceptar equivalencias',
);
assert.ok(
  page.includes('findPreparationItemByBarcode'),
  'la pantalla debe aplicar las equivalencias del catálogo',
);

const firstLine = { id: 1, barcodes: ['12345678'] };
const otherLine = { id: 2, barcodes: ['123456789'] };
const barcodeIndex = indexPreparationBarcodes([firstLine, otherLine]);
assert.equal(findPreparationItemByBarcode(barcodeIndex, ']C1 000123456789'), firstLine);
assert.equal(findPreparationItemByBarcode(barcodeIndex, 'DESCONOCIDO'), undefined);

const catalogIndex = indexPreparationCatalog([
  { code: 'A8', sourceCode: 'ORIGINAL8', article: '9508', color: 'MARINO', colorDescription: 'Azul marino', size: 'T.8' },
  { code: 'A10', sourceCode: '', article: '9508', color: 'MARINO', colorDescription: 'Azul marino', size: '10' },
  { code: 'B8', sourceCode: '', article: '9508', color: 'AZUL', colorDescription: 'Azul claro', size: '8' },
  { code: 'C8', sourceCode: '', article: '19508', color: 'MARINO', colorDescription: 'Azul marino', size: '8' },
]);
assert.deepEqual(barcodesForPreparationItem({ sku: '3/9508/MARINO/8', size: '8' }, catalogIndex), ['A8', 'ORIGINAL8']);
assert.deepEqual(barcodesForPreparationItem({ sku: '3/9508/MARINO/10', size: '10' }, catalogIndex), ['A10']);
assert.ok(
  woo.includes('acceptedPaymentStatusSlug'),
  'debe localizar el estado Pago aceptado',
);
assert.ok(
  woo.includes('x-wp-totalpages'),
  'debe cargar todas las páginas de pedidos',
);
assert.ok(woo.includes('line_items'), 'la consulta debe incluir los productos');

console.log('Módulo Preparar pedidos verificado.');

for (const path of ['app/preparar-reservas/page.tsx', 'app/incidencias/preparar/page.tsx']) {
  const view = read(path);
  for (const component of ['PreparationScanner', 'PreparationProduct', 'PreparationScanAlert']) {
    assert.ok(view.includes('<' + component + ' '), path + ' debe usar ' + component);
  }
}
