import { DashboardReservationsMenu } from './dashboard-reservations-menu';
import type { FormEvent } from 'react';
import { AlertTriangle, PackageCheck, Search, Shirt, Truck, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { formatDashboardDate as fmt } from '@/components/dashboard/common';
import { DashboardModuleLink, dashboardModuleLinks } from './dashboard-module-links';
import type { OrderSearchMatch, SessionUser } from '@/lib/dashboard-types';
import type { IncidentRecord as Incident } from '@/lib/incident-record';

export function GlobalSearchPanel({
  sessionUser,
  onOpenReservations,
  onCreateReservation,
  query,
  loading,
  orderMatches,
  incidentMatches,
  onQueryChange,
  onSubmit,
  onSelectOrder,
  onSelectIncident,
  onOpenPackingList,
  onOpenPickups,
  onOpenShipping,
  onOpenIncidents,
}: {
  sessionUser: SessionUser | null;
  onOpenReservations: () => void;
  onCreateReservation: () => void;
  query: string;
  loading: boolean;
  orderMatches: OrderSearchMatch[];
  incidentMatches: Incident[];
  onQueryChange: (query: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onSelectOrder: (match: OrderSearchMatch) => void;
  onSelectIncident: (match: Incident) => void;
  onOpenPackingList: () => void;
  onOpenPickups: () => void;
  onOpenShipping: () => void;
  onOpenIncidents: () => void;
}) {
  const modules = dashboardModuleLinks(sessionUser);
  const showReservations = sessionUser?.permissions.includes('reservas');
  const permissions = sessionUser?.permissions;
  const hasDesktopActions = modules.length > 0 || showReservations;
  return (
    <section className={hasDesktopActions ? 'search-band search-band-with-modules' : 'search-band'}>
      <div className="search-wrap">
        {permissions?.includes('detalle') ? <>
        <p className="eyebrow">Consulta global</p>
        <h1>¿Qué necesitas localizar?</h1>
        <form onSubmit={onSubmit} className="search-box">
          <Search />
          <Input
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            placeholder="Número de pedido, nombre o teléfono…"
            aria-label="Buscar pedido por número, nombre o teléfono"
          />
          {query && (
            <button
              type="button"
              className="clear"
              onClick={() => onQueryChange('')}
            >
              <X />
            </button>
          )}
          <Button type="submit" disabled={loading}>
            {loading ? 'Buscando…' : 'Buscar'}
          </Button>
        </form>
        </> : <h1>PaddyTools</h1>}
        <nav className="search-quick-actions" aria-label="Accesos de gestión">
          {permissions?.includes('packing') && <Button variant="outline" onClick={onOpenPackingList}>
            <PackageCheck /> PackingList
          </Button>}
          {permissions?.includes('recogidas') && <Button variant="outline" onClick={onOpenPickups}>
            <Shirt /> Recogidas
          </Button>}
          {permissions?.includes('envios') && <Button variant="outline" onClick={onOpenShipping}>
            <Truck /> ¿Envío?
          </Button>}
          {permissions?.includes('incidencias') && <Button variant="outline" onClick={onOpenIncidents}>
            <AlertTriangle /> Incidencias
          </Button>}
        </nav>
        {orderMatches.length > 0 && (
          <div className="order-search-results" aria-live="polite">
            <p>
              {orderMatches.length} pedido
              {orderMatches.length === 1 ? '' : 's'} encontrado
              {orderMatches.length === 1 ? '' : 's'}. Selecciona uno:
            </p>
            {orderMatches.map((match) => (
              <button
                type="button"
                key={match.id}
                onClick={() => onSelectOrder(match)}
              >
                <span>
                  <b>{match.number}</b> ·{' '}
                  {match.customerName || 'Cliente sin nombre'}
                </span>
                <small>
                  {[
                    match.phone,
                    match.email,
                    match.dateCreated ? fmt(match.dateCreated) : '',
                    match.total,
                    match.statusLabel,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </small>
              </button>
            ))}
          </div>
        )}
        {incidentMatches.length > 0 && (
          <div
            className="order-search-results incident-search-results"
            aria-live="polite"
          >
            <p>
              {incidentMatches.length} incidencia
              {incidentMatches.length === 1 ? '' : 's'} encontrada
              {incidentMatches.length === 1 ? '' : 's'}. Selecciona una:
            </p>
            {incidentMatches.map((match) => (
              <button
                type="button"
                key={match.id}
                onClick={() => onSelectIncident(match)}
              >
                <span>
                  <b>{match.orderNumber}</b> ·{' '}
                  {match.customerName || 'Cliente sin nombre'}
                </span>
                <small>
                  {[
                    match.customerPhone,
                    match.customerEmail,
                    match.incidentDate,
                    match.solved ? 'Resuelta' : 'Pendiente',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </small>
              </button>
            ))}
          </div>
        )}
      </div>
      {hasDesktopActions && <nav className="desktop-module-links" aria-label="Módulos de trabajo">
        {modules.map((module) => <DashboardModuleLink key={module.href} module={module} desktop />)}
        {showReservations && <DashboardReservationsMenu desktop onOpenReservations={onOpenReservations} onCreateReservation={onCreateReservation} />}
      </nav>}
    </section>
  );
}
