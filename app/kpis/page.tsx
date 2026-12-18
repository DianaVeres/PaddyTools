'use client';

/**
 * DOCUMENTACIÓN PADDYTOOLS
 * Módulo de interfaz responsable de indicadores KPI.
 * Consulta esta cabecera y los comentarios de las funciones exportadas antes de modificar el archivo.
 */

import { FormEvent, useEffect, useState } from 'react';
import { ArrowLeft, BarChart3, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { KpiDashboard } from '@/components/kpis/kpi-dashboard';
import { ProductivityDashboard } from '@/components/kpis/productivity-dashboard';
import { QualityDashboard } from '@/components/kpis/quality-dashboard';
import {
  deleteKpiWorkLog,
  loadKpiSnapshot,
  loadKpiWorkLogs,
} from '@/lib/kpi-client';
import { loadQuality, type QualityResponse } from '@/lib/quality-client';
import type { KpiSnapshot } from '@/lib/kpi-metrics';
import type { KpiWorkLog } from '@/lib/kpi-work-log';
import './kpis.css';

const localDate = (date: Date) => date.toLocaleDateString('en-CA');
const sameWorker = (left: string, right: string) =>
  left.trim().toLowerCase() === right.trim().toLowerCase();
const initialDates = () => {
  const now = new Date();
  return {
    from: localDate(new Date(now.getFullYear(), now.getMonth(), 1)),
    to: localDate(now),
  };
};

/** Renderiza la pantalla principal de indicadores KPI y coordina sus interacciones. */
export default function KpisPage() {
  const [dates, setDates] = useState(initialDates);
  const [data, setData] = useState<KpiSnapshot | null>(null);
  const [logs, setLogs] = useState<KpiWorkLog[]>([]);
  const [allLogs, setAllLogs] = useState<KpiWorkLog[]>([]);
  const [quality, setQuality] = useState<QualityResponse | null>(null);
  const [selectedWorker, setSelectedWorker] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  async function loadKpis(nextDates = dates) {
    setLoading(true);
    setError('');
    try {
      const [snapshot, workLogs, qualityData] = await Promise.all([
        loadKpiSnapshot(nextDates.from, nextDates.to, selectedWorker),
        loadKpiWorkLogs(nextDates.from, nextDates.to),
        loadQuality(nextDates.from, nextDates.to, selectedWorker),
      ]);
      setData(snapshot);
      setAllLogs(workLogs);
      setLogs(
        selectedWorker
          ? workLogs.filter((log) =>
              sameWorker(log.workerEmail, selectedWorker),
            )
          : workLogs,
      );
      setQuality(qualityData);
    } catch (loadError) {
      setData(null);
      setLogs([]);
      setAllLogs([]);
      setQuality(null);
      setError(
        loadError instanceof Error
          ? loadError.message
          : 'No se pudieron cargar los KPI.',
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadKpis(initialDates());
  }, []);
  useEffect(() => {
    if (data) void loadKpis();
  }, [selectedWorker]);
  useEffect(() => {
    const refresh = () => void loadKpis();
    window.addEventListener('paddytools:kpi-saved', refresh);
    return () => window.removeEventListener('paddytools:kpi-saved', refresh);
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    void loadKpis();
  }
  async function removeLog(id: string) {
    if (!window.confirm('¿Eliminar este registro de trabajo?')) return;
    try {
      await deleteKpiWorkLog(id);
      await loadKpis();
    } catch (deleteError) {
      setError(
        deleteError instanceof Error
          ? deleteError.message
          : 'No se pudo eliminar el registro.',
      );
    }
  }

  const selectedWorkerName = [
    ...(quality?.workers || []).map(
      (worker) => [worker.email, worker.displayName] as const,
    ),
    ...allLogs.map((log) => [log.workerEmail, log.workerName] as const),
  ].find(([email]) => sameWorker(email, selectedWorker))?.[1];

  return (
    <main className="kpi-page">
      <header className="kpi-topbar">
        <a className="kpi-brand" href="/">
          <img src="/paddy-logo-granate.png" alt="Paddy" />
          <span>
            <strong>PaddyTools · KPIs</strong>
            <small>Productividad y mejora continua</small>
          </span>
        </a>
        <div id="kpi-timer-slot" className="kpi-timer-slot" />
        <Button variant="outline" onClick={() => window.location.assign('/')}>
          <ArrowLeft /> Gestión unificada
        </Button>
      </header>
      <section className="kpi-hero">
        <div>
          <span>CUADRO DE MANDO</span>
          <h1>Indicadores de productividad</h1>
          <p>
            Consulta el trabajo realizado, la calidad y la evolución de las
            incidencias.
          </p>
        </div>
        <BarChart3 />
      </section>
      <form className="kpi-filters" onSubmit={submit}>
        <label>
          Desde
          <Input
            type="date"
            value={dates.from}
            onChange={(event) =>
              setDates({ ...dates, from: event.target.value })
            }
          />
        </label>
        <label>
          Hasta
          <Input
            type="date"
            value={dates.to}
            onChange={(event) => setDates({ ...dates, to: event.target.value })}
          />
        </label>
        <label>
          Persona
          <select
            value={selectedWorker}
            onChange={(event) => setSelectedWorker(event.target.value)}
          >
            <option value="">Todas las personas</option>
            {[
              ...new Map([
                ...(quality?.workers || []).map(
                  (worker) => [worker.email, worker.displayName] as const,
                ),
                ...allLogs.map(
                  (log) => [log.workerEmail, log.workerName] as const,
                ),
              ]).entries(),
            ].map(([email, name]) => (
              <option key={email} value={email}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <Button type="submit" disabled={loading}>
          {loading ? <RefreshCw className="spin" /> : <BarChart3 />} Actualizar
          indicadores
        </Button>
      </form>
      <p className="kpi-filter-scope">
        {selectedWorker
          ? `Vista individual: ${selectedWorkerName || selectedWorker}. Tiempos, tareas y calidad filtrados para esta persona.`
          : 'Vista general: datos conjuntos de todas las personas.'}
      </p>
      {error && <div className="kpi-error">{error}</div>}
      {loading && !data ? (
        <div className="kpi-loading">
          <RefreshCw className="spin" /> Calculando indicadores…
        </div>
      ) : (
        data &&
        quality && (
          <>
            {!selectedWorker && <KpiDashboard data={data} />}
            <ProductivityDashboard
              data={data}
              logs={logs}
              onDelete={(id) => void removeLog(id)}
            />
            <QualityDashboard
              data={quality}
              onChanged={() => void loadKpis()}
            />
          </>
        )
      )}
    </main>
  );
}
