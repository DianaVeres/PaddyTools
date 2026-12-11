import type { ReactNode } from 'react';

export function ReturnsNavigation({ active, children }: { active: 'register' | 'received'; children?: ReactNode }) {
  const linkStyle = 'rounded-lg border bg-white p-2.5 aria-[current=page]:border-[#12304c] aria-[current=page]:bg-[#12304c] aria-[current=page]:text-white';
  return (
    <div className="flex min-w-0 flex-wrap items-end gap-2">
      <nav aria-label="Devoluciones" className="flex flex-wrap gap-2">
        <a className={linkStyle} aria-current={active === 'register' ? 'page' : undefined} href="/gestionar-devoluciones">Registrar recepción</a>
        <a className={linkStyle} aria-current={active === 'received' ? 'page' : undefined} href="/gestionar-devoluciones/recibidas">Devoluciones recibidas</a>
      </nav>
      {children}
    </div>
  );
}
