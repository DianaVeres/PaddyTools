/**
 * DOCUMENTACIÓN PADDYTOOLS
 * Módulo de interfaz responsable de devoluciones.
 * Consulta esta cabecera y los comentarios de las funciones exportadas antes de modificar el archivo.
 */
import type { ReactNode } from 'react';

const returnViews = [
  { id: 'register', href: '/gestionar-devoluciones', label: 'Registrar recepción' },
  { id: 'received', href: '/gestionar-devoluciones/recibidas', label: 'Devoluciones recibidas' },
] as const;

/** Expone ReturnsNavigation para reutilizar esta responsabilidad de devoluciones en otros módulos. */
export function ReturnsNavigation({ current, children }: {
  current: (typeof returnViews)[number]['id'];
  children?: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-wrap items-end gap-2">
      <nav aria-label="Devoluciones" className="flex flex-wrap gap-2">
        {returnViews.map((view) => (
          <a
            key={view.id}
            href={view.href}
            aria-current={current === view.id ? 'page' : undefined}
            className="rounded-lg border bg-white p-2.5 aria-[current=page]:border-primary aria-[current=page]:bg-primary aria-[current=page]:text-primary-foreground"
          >
            {view.label}
          </a>
        ))}
      </nav>
      {children}
    </div>
  );
}
