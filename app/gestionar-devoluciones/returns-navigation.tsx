import type { ReactNode } from 'react';

export function ReturnsNavigation({ children }: { children?: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-wrap items-end gap-2">
      <nav aria-label="Devoluciones" className="flex flex-wrap gap-2">
        <a className="rounded-lg border bg-white p-2.5" href="/gestionar-devoluciones">Registrar recepción</a>
        <a className="rounded-lg border bg-white p-2.5" href="/gestionar-devoluciones/recibidas">Devoluciones recibidas</a>
      </nav>
      {children}
    </div>
  );
}
