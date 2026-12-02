import { ShoppingBag, AlertTriangle, Mail, PackageCheck, ScanBarcode, Undo2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { SessionUser } from '@/lib/dashboard-types';

const modules = [
  { href: '/preparar-pedidos', label: 'Preparar pedidos', icon: PackageCheck, className: 'order-preparation', permissions: ['pedidos'] },
  { href: '/incidencias/preparar', label: 'Preparar incidencias', icon: AlertTriangle, className: 'order-preparation', permissions: ['incidencias'] },
  { href: '/recogidas-tienda', label: 'Recogidas en tienda', icon: ShoppingBag, className: 'order-preparation', permissions: [] },
  { href: '/gestionar-devoluciones', label: 'Gestionar devoluciones', icon: Undo2, className: '', permissions: ['pedidos', 'detalle'] },
  { href: '/hotline', label: 'Hotline', icon: Mail, className: 'hotline', permissions: ['hotline'] },
  { href: '/inventarios', label: 'Inventarios', icon: ScanBarcode, className: 'inventories', permissions: ['inventarios'] },
] as const;

export function dashboardModuleLinks(user: SessionUser | null) {
  return modules.filter((module) =>
    module.href === '/recogidas-tienda'
      ? user?.permissions.some((permission) => ['pedidos', 'reservas', 'incidencias'].includes(permission))
      : module.permissions.every((permission) => user?.permissions.includes(permission)),
  );
}

export function DashboardModuleLink({ module, desktop = false }: {
  module: (typeof modules)[number];
  desktop?: boolean;
}) {
  const Icon = module.icon;
  return <Button variant="outline" nativeButton={false} render={<a href={module.href} />}
    className={desktop ? 'desktop-module-link' : `action-button header-module-link ${module.className}`}>
    <Icon /> {module.label}
  </Button>;
}
