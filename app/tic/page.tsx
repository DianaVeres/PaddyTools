'use client';

/**
 * DOCUMENTACIÓN PADDYTOOLS
 * Módulo de interfaz responsable de administración TIC.
 * Consulta esta cabecera y los comentarios de las funciones exportadas antes de modificar el archivo.
 */

// MAPA TIC: portada del área técnica y enlaces a Permisos, Base de datos y Desarrollo.

import Link from 'next/link';

import { ArrowLeft, Code2, Database, ShieldCheck } from 'lucide-react';
import './tic.css';

/** Renderiza la pantalla principal de administración TIC y coordina sus interacciones. */
export default function TicHomePage() {
  return (
    <main className="tic-home">
      <header>
        <Link href="/">
          <ArrowLeft /> Volver a PaddyTools
        </Link>
        <p>ADMINISTRACIÓN · ACCESO RESTRINGIDO</p>
        <h1>TIC</h1>
        <span>Selecciona el área que quieres gestionar.</span>
      </header>
      {/* Las tres tarjetas usan navegación directa para evitar fallos de transición en Vinext. */}
      <section className="tic-home-grid">
        {/* oxlint-disable-next-line next/no-html-link-for-pages */}
        <a href="/tic/permisos">
          <ShieldCheck />
          <div>
            <b>Permisos</b>
            <span>
              Usuarios, altas, bajas, personal de tienda y permisos de acceso.
            </span>
          </div>
        </a>
        {/* oxlint-disable-next-line next/no-html-link-for-pages */}
        <a href="/tic/bases-datos">
          <Database />
          <div>
            <b>Base de datos</b>
            <span>
              Vista técnica para desarrolladores de la copia íntegra de STM
              almacenada en D1.
            </span>
          </div>
        </a>
        {/* oxlint-disable-next-line next/no-html-link-for-pages */}
        <a href="/tic/desarrollo">
          <Code2 />
          <div>
            <b>Desarrollo</b>
            <span>
              Edita PaddyTools en una rama segura, ejecuta las pruebas y prepara
              la revisión antes de publicar.
            </span>
          </div>
        </a>
      </section>
    </main>
  );
}
