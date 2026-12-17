'use client';

import { STORE_OPERATOR_PAGE } from '@/lib/session-operator';
import { hasTechnicalOnlyAccess } from '@/lib/technical-sheet-access';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  KPI_ACTIVITIES,
  MAINTENANCE_KPI_ACTIVITY,
  MANUAL_KPI_ACTIVITIES,
  type KpiActivity,
} from '@/lib/kpi-work-log';
import { canManageMaintenance } from '@/lib/permissions';
import { loadInitialStatusOrderCount, loadMaintenanceTimer, saveKpiWorkLog, saveMaintenanceTimer } from '@/lib/kpi-client';
import type { MaintenanceTimer } from '@/lib/kpi-maintenance-timer';
import {
  AUTOMATIC_WORK_MESSAGE,
  beginAutomaticWork,
  cancelAutomaticWork,
  completeAutomaticWork,
  type AutomaticWorkMessage,
} from '@/lib/kpi-auto-timer';
import styles from './kpi-timer.module.css';

type ActiveTimer = {
  activity: KpiActivity;
  startedIso: string;
  initialOrders?: number;
  volumeCutoff?: string;
};
const storageKey = 'paddytools-kpi-active-timer';
const emptyCounts = { orders: 0, products: 0, packingLists: 0, notes: '' };
const clock = (date: Date) =>
  date.toLocaleTimeString('es-ES', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
const elapsedText = (milliseconds: number) => {
  const seconds = Math.max(0, Math.floor(milliseconds / 1000));
  const hours = Math.floor(seconds / 3600)
    .toString()
    .padStart(2, '0');
  const minutes = Math.floor((seconds % 3600) / 60)
    .toString()
    .padStart(2, '0');
  const rest = (seconds % 60).toString().padStart(2, '0');
  return `${hours}:${minutes}:${rest}`;
};

export function KpiTimer() {
  const [available, setAvailable] = useState(false);
  const [maintenanceAllowed, setMaintenanceAllowed] = useState(false);
  const [activity, setActivity] = useState<KpiActivity>('preparacion');
  const [localActive, setLocalActive] = useState<ActiveTimer | null>(null);
  const [maintenanceTimer, setMaintenanceTimer] = useState<MaintenanceTimer | null>(null);
  const maintenanceRevision = useRef(0);
  const previousMaintenanceId = useRef<string | undefined>(undefined);
  const active = localActive ?? maintenanceTimer;
  const [now, setNow] = useState(Date.now);
  const [completing, setCompleting] = useState(false);
  const [starting, setStarting] = useState(false);
  const [counts, setCounts] = useState(emptyCounts);
  const [error, setError] = useState('');
  const [headerSlot, setHeaderSlot] = useState<HTMLElement | null>(null);
  const activateLocalTimer = useCallback((timer: ActiveTimer) => {
    setLocalActive(timer);
    if (timer.activity !== 'estado_inicial') return;
    setCounts((current) => ({
      ...current,
      orders: typeof timer.initialOrders === 'number' ? timer.initialOrders : current.orders,
      notes: timer.volumeCutoff ? `Pedidos en Pago Aceptado hasta ${timer.volumeCutoff}.` : current.notes,
    }));
  }, []);
  const applyMaintenanceTimer = useCallback((timer: MaintenanceTimer | null, keepLocalForm = false) => {
    const previous = previousMaintenanceId.current;
    if (previous === timer?.id) return;
    previousMaintenanceId.current = timer?.id;
    setMaintenanceTimer(timer);
    if (!keepLocalForm) {
      setCompleting(false);
      setCounts(emptyCounts);
      setNow(Date.now());
    }
    if (previous) window.dispatchEvent(new CustomEvent('paddytools:kpi-saved'));
  }, []);
  useEffect(() => {
    if (['/login', STORE_OPERATOR_PAGE].includes(window.location.pathname)) return;
    fetch('/api/auth/session', { cache: 'no-store' }).then(async (response) => {
      if (!response.ok) return;
      const data = (await response.json()) as {
        user?: { email: string; displayName: string; permissions: string[] };
      };
      if (hasTechnicalOnlyAccess(data.user?.email) || !data.user?.permissions.includes('kpis')) return;
      setHeaderSlot(document.getElementById('kpi-timer-slot'));
      setMaintenanceAllowed(canManageMaintenance(data.user));
      setAvailable(true);
      const stored = localStorage.getItem(storageKey);
      if (!stored) return;
      let legacy: ActiveTimer;
      try {
        legacy = JSON.parse(stored) as ActiveTimer;
        if (!legacy || typeof legacy.startedIso !== 'string' || !Number.isFinite(Date.parse(legacy.startedIso)))
          throw new Error('Contador local no válido.');
      } catch {
        localStorage.removeItem(storageKey);
        return;
      }
      if (legacy.activity !== 'mantenimiento') {
        activateLocalTimer(legacy);
        return;
      }
      if (canManageMaintenance(data.user)) {
        maintenanceRevision.current++;
        const timer = await saveMaintenanceTimer({ action: 'start', legacyStartedIso: legacy.startedIso });
        maintenanceRevision.current++;
        applyMaintenanceTimer(timer);
        if (localStorage.getItem(storageKey) === stored) localStorage.removeItem(storageKey);
      }
    }).catch(() => setError('No se pudo recuperar el contador de trabajo.'));
  }, [activateLocalTimer, applyMaintenanceTimer]);
  useEffect(() => {
    if (!maintenanceAllowed) return;
    const controller = new AbortController();
    let loading = false;
    async function refresh() {
      if (loading || document.hidden) return;
      loading = true;
      const revision = maintenanceRevision.current;
      try {
        const timer = await loadMaintenanceTimer(controller.signal);
        if (!controller.signal.aborted && revision === maintenanceRevision.current)
          applyMaintenanceTimer(timer, Boolean(localActive));
      } catch {
        // El siguiente refresco vuelve a consultar el estado compartido.
      } finally {
        loading = false;
      }
    }
    void refresh();
    const poll = window.setInterval(refresh, 5000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      controller.abort();
      window.clearInterval(poll);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [applyMaintenanceTimer, localActive, maintenanceAllowed]);
  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [active]);
  useEffect(() => {
    const receiveAutomaticWork = (
      event: MessageEvent<AutomaticWorkMessage>,
    ) => {
      if (event.origin !== window.location.origin) return;
      const message = event.data;
      if (!message || message.type !== AUTOMATIC_WORK_MESSAGE || !message.key)
        return;
      if (message.action === 'start' && message.activity)
        beginAutomaticWork(
          message.key,
          message.activity,
          message.context || '',
        );
      if (message.action === 'cancel') cancelAutomaticWork(message.key);
      if (message.action === 'complete')
        void completeAutomaticWork(message.key, message.counts || {}).catch(
          () => undefined,
        );
    };
    window.addEventListener('message', receiveAutomaticWork);
    return () => window.removeEventListener('message', receiveAutomaticWork);
  }, []);
  const elapsed = useMemo(
    () => (active ? now - new Date(active.startedIso).getTime() : 0),
    [active, now],
  );
  const timerActivities = useMemo(
    () =>
      maintenanceAllowed
        ? [...MANUAL_KPI_ACTIVITIES, MAINTENANCE_KPI_ACTIVITY]
        : MANUAL_KPI_ACTIVITIES,
    [maintenanceAllowed],
  );
  if (!available) return null;
  async function start() {
    setStarting(true);
    setError('');
    try {
      if (activity === 'mantenimiento') {
        maintenanceRevision.current++;
        const timer = await saveMaintenanceTimer({ action: 'start' });
        maintenanceRevision.current++;
        applyMaintenanceTimer(timer);
        return;
      }
      const started = new Date();
      let initialOrders: number | undefined;
      let volumeCutoff: string | undefined;
      if (activity === 'estado_inicial') {
        const exclusiveCutoff = started.toLocaleDateString('en-CA');
        const result = await loadInitialStatusOrderCount(exclusiveCutoff);
        if (!result.orders)
          throw new Error(
            'No hay pedidos en Pago Aceptado hasta ayer para medir esta tarea.',
          );
        initialOrders = result.orders;
        const previousDay = new Date(started);
        previousDay.setDate(previousDay.getDate() - 1);
        volumeCutoff = previousDay.toLocaleDateString('en-CA');
      }
      const next = {
        activity,
        startedIso: started.toISOString(),
        initialOrders,
        volumeCutoff,
      };
      localStorage.setItem(storageKey, JSON.stringify(next));
      activateLocalTimer(next);
      setNow(Date.now());
    } catch (startError) {
      setError(
        startError instanceof Error
          ? startError.message
          : 'No se pudo iniciar el contador.',
      );
    } finally {
      setStarting(false);
    }
  }
  async function finish() {
    if (!active) return;
    setError('');
    try {
      if (active.activity === 'mantenimiento' && maintenanceTimer) {
        maintenanceRevision.current++;
        const timer = await saveMaintenanceTimer({ action: 'finish', id: maintenanceTimer.id, ...counts });
        maintenanceRevision.current++;
        applyMaintenanceTimer(timer);
        return;
      }
      const started = new Date(active.startedIso);
      const ended = new Date();
      await saveKpiWorkLog({
        workDate: started.toLocaleDateString('en-CA'),
        activity: active.activity,
        startedAt: clock(started),
        endedAt: clock(ended),
        measuredMinutes: Math.max(
          1,
          Math.ceil((ended.getTime() - started.getTime()) / 60000),
        ),
        ...counts,
      });
      localStorage.removeItem(storageKey);
      setLocalActive(null);
      setCompleting(false);
      setCounts(emptyCounts);
      window.dispatchEvent(new CustomEvent('paddytools:kpi-saved'));
    } catch (finishError) {
      setError(
        finishError instanceof Error
          ? finishError.message
          : 'No se pudo guardar el tiempo.',
      );
    }
  }
  const name =
    KPI_ACTIVITIES.find(([value]) => value === active?.activity)?.[1] || '';
  const timer = (
    <aside
      className={`${styles.timer} ${headerSlot ? styles.headerTimer : styles.floatingTimer} ${completing ? styles.expanded : ''}`}
      aria-label="Contador de productividad"
    >
      {!active ? (
        <div className={styles.closed}>
          <select
            value={activity}
            onChange={(e) => setActivity(e.target.value as KpiActivity)}
          >
            {timerActivities.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
          <button disabled={starting} onClick={() => void start()}>
            {starting ? 'Iniciando…' : 'Iniciar'}
          </button>
          {error && <p className={styles.error}>{error}</p>}
        </div>
      ) : completing ? (
        <div className={styles.form}>
          <h3>Terminar: {name}</h3>
          <p>Indica las unidades realizadas durante {elapsedText(elapsed)}.</p>
          {(['orders', 'products', 'packingLists'] as const).map((field) => (
            <label key={field}>
              {field === 'orders'
                ? 'Pedidos'
                : field === 'products'
                  ? 'Productos'
                  : 'PackingLists'}
              <input
                type="number"
                min={0}
                value={counts[field]}
                readOnly={
                  localActive?.activity === 'estado_inicial' &&
                  field === 'orders' &&
                  typeof localActive.initialOrders === 'number'
                }
                onChange={(e) =>
                  setCounts({ ...counts, [field]: Number(e.target.value) })
                }
              />
            </label>
          ))}
          <label className={styles.wide}>
            Observaciones
            <input
              value={counts.notes}
              onChange={(e) => setCounts({ ...counts, notes: e.target.value })}
            />
          </label>
          {error && <p className={styles.error}>{error}</p>}
          <button
            className={styles.secondary}
            onClick={() => setCompleting(false)}
          >
            Seguir contando
          </button>
          <button onClick={() => void finish()}>Guardar y terminar</button>
        </div>
      ) : (
        <div className={styles.active}>
          <span className={styles.pulse} />
          <div>
            <span>{name}</span>
            <strong>{elapsedText(elapsed)}</strong>
          </div>
          <button onClick={() => setCompleting(true)}>Terminar</button>
        </div>
      )}
    </aside>
  );
  return headerSlot ? createPortal(timer, headerSlot) : timer;
}
