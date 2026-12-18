/**
 * DOCUMENTACIÓN PADDYTOOLS
 * Módulo de interfaz responsable de gestionar devoluciones.
 * Consulta esta cabecera y los comentarios de las funciones exportadas antes de modificar el archivo.
 */
import type { ReactNode } from 'react';
import '../preparar-pedidos/preparar-pedidos.css';

/** Renderiza la pantalla principal de gestionar devoluciones y coordina sus interacciones. */
export default function ReturnsLayout({ children }: { children: ReactNode }) {
  return (
    <main className="order-preparation-page min-h-screen">
      <header className="order-preparation-topbar">
        <a href="/">← PaddyTools</a>
        <strong>Gestionar devoluciones</strong>
      </header>
      <div className="order-preparation-shell grid min-w-0 gap-3">
        {children}
      </div>
    </main>
  );
}
