import { CalendarDays, ChevronDown, ScanBarcode } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

export function DashboardReservationsMenu({ onOpenReservations, onCreateReservation, desktop = false }: {
  onOpenReservations: () => void;
  onCreateReservation: () => void;
  desktop?: boolean;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button className={desktop ? "desktop-module-link desktop-reservations" : "action-button reservation header-module-link"} variant="outline" />
        }
      >
        <CalendarDays /> Reservas <ChevronDown />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="reservation-menu">
        <DropdownMenuItem onClick={onOpenReservations}>
          <CalendarDays /> Ver reservas
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => window.location.assign('/preparar-reservas')}>
          <ScanBarcode /> Preparar reservas
        </DropdownMenuItem>
        <DropdownMenuItem onClick={onCreateReservation}>
          <CalendarDays /> Generar reserva
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
