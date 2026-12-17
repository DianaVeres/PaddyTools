import { useState } from 'react';
import {
  BarChart3,
  ClipboardList,
  LogOut,
  Menu,
  ShieldCheck,
  Store,
} from 'lucide-react';
import {
  DashboardModuleLink,
  dashboardModuleLinks,
} from './dashboard-module-links';
import { Button } from '@/components/ui/button';
import { DashboardReservationsMenu } from './dashboard-reservations-menu';
import type { SessionUser } from '@/lib/dashboard-types';
import { isPermissionsAdmin } from '@/lib/module-permissions';

function userInitials(user: SessionUser | null) {
  return (
    user?.displayName
      .split(/\s+/)
      .map((part) => part[0])
      .join('')
      .slice(0, 2)
      .toUpperCase() || '··'
  );
}

export function DashboardHeader({
  sessionUser,
  onOpenKpis,
  onOpenWooCommerce,
  onOpenTechnicalSheets,
  onOpenReservations,
  onCreateReservation,
  onLogout,
}: {
  sessionUser: SessionUser | null;
  onOpenKpis: () => void;
  onOpenWooCommerce: () => void;
  onOpenTechnicalSheets: () => void;
  onOpenReservations: () => void;
  onCreateReservation: () => void;
  onLogout: () => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const modules = dashboardModuleLinks(sessionUser);
  return (
    <header className="topbar" data-menu-open={menuOpen}>
      <a className="brand" href="#">
        <img className="brand-mark" src="/paddy-logo-granate.png" alt="Paddy" />
        <span>
          <strong>PaddyTools</strong>
          <small>Gestión Paddy</small>
        </span>
      </a>
      <Button
        type="button"
        variant="outline"
        className="mobile-menu-toggle"
        aria-expanded={menuOpen}
        aria-controls="kpi-timer-slot dashboard-top-actions"
        onClick={() => setMenuOpen((open) => !open)}
      >
        <Menu aria-hidden="true" /> {menuOpen ? 'Ocultar' : 'Menú'}
      </Button>
      <div id="kpi-timer-slot" className="kpi-timer-slot" />
      <div id="dashboard-top-actions" className="top-actions">
        {sessionUser?.permissions.includes('fabricacion') && (
          <Button
            type="button"
            className="action-button"
            variant="outline"
            onClick={() => window.location.assign('/orden-fabricacion')}
          >
            <ClipboardList /> Orden de fabricación
          </Button>
        )}
        {sessionUser?.permissions.includes('kpis') && (
          <Button
            className="action-button kpis"
            variant="outline"
            onClick={onOpenKpis}
          >
            <BarChart3 /> KPIs
          </Button>
        )}
        {modules
          .filter(
            (module) =>
              module.href === '/recogidas-tienda' ||
              ['pedidos', 'incidencias'].includes(module.permissions[0] ?? ''),
          )
          .map((module) => (
            <DashboardModuleLink key={module.href} module={module} />
          ))}
        {sessionUser?.permissions.includes('woocommerce') && (
          <Button
            className="action-button woocommerce"
            variant="outline"
            onClick={onOpenWooCommerce}
          >
            <Store /> WooCommerce
          </Button>
        )}
        {modules
          .filter(
            (module) =>
              !(
                module.href === '/recogidas-tienda' ||
                ['pedidos', 'incidencias'].includes(module.permissions[0] ?? '')
              ),
          )
          .map((module) => (
            <DashboardModuleLink key={module.href} module={module} />
          ))}
        {sessionUser?.permissions.includes('fichas') && (
          <Button
            className="action-button technical-sheets"
            variant="outline"
            onClick={onOpenTechnicalSheets}
          >
            <ClipboardList /> Fichas técnicas
          </Button>
        )}
        {sessionUser?.permissions.includes('reservas') && (
          <DashboardReservationsMenu
            onOpenReservations={onOpenReservations}
            onCreateReservation={onCreateReservation}
          />
        )}
        {isPermissionsAdmin(sessionUser?.email) && (
          <Button
            variant="outline"
            className="action-button"
            onClick={() => window.location.assign('/tic')}
          >
            <ShieldCheck /> TIC
          </Button>
        )}
        <span className="divider" />
        <button className="user-chip" onClick={onLogout} title="Cerrar sesión">
          <span>{userInitials(sessionUser)}</span>
          <b>{sessionUser?.displayName || 'Usuario'}</b>
          <LogOut size={15} />
        </button>
      </div>
    </header>
  );
}
