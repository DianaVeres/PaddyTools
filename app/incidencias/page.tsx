'use client';

/**
 * DOCUMENTACIÓN PADDYTOOLS
 * Módulo de interfaz responsable de incidencias.
 * Consulta esta cabecera y los comentarios de las funciones exportadas antes de modificar el archivo.
 */

import { useEffect, useState } from 'react';

/** Renderiza la pantalla principal de incidencias y coordina sus interacciones. */
export default function IncidenciasPage() {
  const [frameSource, setFrameSource] = useState('/incidencias-app.html');
  useEffect(() => {
    setFrameSource(`/incidencias-app.html${window.location.search}`);
  }, []);
  return (
    <main className="incidents-page-shell">
      <header className="incidents-timer-header">
        <a href="/">PaddyTools · Incidencias</a>
        <div id="kpi-timer-slot" className="kpi-timer-slot" />
      </header>
      <iframe
        src={frameSource}
        title="Paddy · Incidencias de pedidos"
      />
    </main>
  );
}
