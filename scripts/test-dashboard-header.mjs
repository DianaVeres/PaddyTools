import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const component = readFileSync(
  resolve(root, 'components/dashboard/dashboard-header.tsx'),
  'utf8',
);
const page = readFileSync(resolve(root, 'app/page.tsx'), 'utf8');
const css = readFileSync(resolve(root, 'app/globals.css'), 'utf8');
const wooAdminRoute = readFileSync(
  resolve(root, 'app/api/woocommerce-admin/route.ts'),
  'utf8',
);

const reservationsMenu = readFileSync(resolve(root, 'components/dashboard/dashboard-reservations-menu.tsx'), 'utf8');
for (const fragment of [
  'DashboardHeader',
  '/paddy-logo-granate.png',
  'PaddyTools',
  'KPIs',
  'WooCommerce',
  'Reservas',
  'Ver reservas',
  'Generar reserva',
  'DropdownMenuTrigger',
  'userInitials(sessionUser)',
  'onLogout',
]) {
  if (!component.includes(fragment) && !reservationsMenu.includes(fragment))
    throw new Error(`La cabecera principal ha perdido: ${fragment}`);
}
if (!page.includes('@/components/dashboard/dashboard-header'))
  throw new Error('La pantalla no usa la cabecera principal compartida.');
for (const prop of [
  'sessionUser={sessionUser}',
  "window.location.assign('/kpis')",
  "window.open('/api/woocommerce-admin', '_blank', 'noopener,noreferrer')",
  'void openReservation()',
  'void logout()',
]) {
  if (!page.includes(prop))
    throw new Error(`La pantalla no entrega a la cabecera: ${prop}`);
}
if (!wooAdminRoute.includes("'https://paddy.es/wp-admin/'"))
  throw new Error('El acceso de WooCommerce no abre el escritorio de Paddy.');
if (!css.includes('@media (min-width: 391px) and (max-width: 520px)'))
  throw new Error('Falta la distribución específica para móviles tipo iPhone.');

const links = readFileSync(resolve(root, 'components/dashboard/dashboard-module-links.tsx'), 'utf8');
const searchPanel = readFileSync(resolve(root, 'components/dashboard/global-search-panel.tsx'), 'utf8');
for (const href of ['/preparar-pedidos', '/gestionar-devoluciones', '/hotline', '/inventarios']) {
  if (!links.includes(href)) throw new Error(`Falta el acceso ${href}.`);
}
if (!component.includes('<DashboardModuleLink') || !searchPanel.includes('<DashboardModuleLink') ||
    !css.includes('@media (min-width: 1024px) and (hover: hover) and (pointer: fine)'))
  throw new Error('Los accesos deben estar disponibles en el menú móvil y en la banda de ordenador.');
console.log('Cabecera principal verificada.');
