import { readJsonResponse } from '@/lib/http-response';
import type { KpiSnapshot } from '@/lib/kpi-metrics';
import type { KpiWorkLog } from '@/lib/kpi-work-log';
import type { MaintenanceTimer } from '@/lib/kpi-maintenance-timer';

async function request<T>(url: string, init?: RequestInit) {
  const response = await fetch(url, init);
  const data = await readJsonResponse<T & { error?: string }>(response);
  if (!response.ok)
    throw new Error(data.error || 'No se pudo completar la operación de KPI.');
  return data;
}

export function loadKpiSnapshot(from: string, to: string, worker = '') {
  const params = new URLSearchParams({ from, to });
  if (worker) params.set('worker', worker);
  return request<KpiSnapshot>(`/api/kpis?${params}`, { cache: 'no-store' });
}

export async function loadKpiWorkLogs(from: string, to: string) {
  const params = new URLSearchParams({ from, to });
  const data = await request<{ logs?: KpiWorkLog[] }>(
    `/api/kpi-work-logs?${params}`,
    { cache: 'no-store' },
  );
  return data.logs || [];
}

export async function saveKpiWorkLog(input: Record<string, unknown>) {
  const data = await request<{ log?: KpiWorkLog }>('/api/kpi-work-logs', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
  });
  if (!data.log) throw new Error('No se pudo guardar el registro de trabajo.');
  return data.log;
}

const maintenanceTimerUrl = '/api/kpi-maintenance-timer';

export async function loadMaintenanceTimer(signal: AbortSignal) {
  const { timer } = await request<{ timer: MaintenanceTimer | null }>(maintenanceTimerUrl, {
    cache: 'no-store', signal,
  });
  return timer;
}

export async function saveMaintenanceTimer(input: Record<string, unknown>) {
  const { timer } = await request<{ timer: MaintenanceTimer | null }>(maintenanceTimerUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
  });
  return timer;
}

export function loadInitialStatusOrderCount(exclusiveCutoffDate: string) {
  const params = new URLSearchParams({ before: exclusiveCutoffDate });
  return request<{
    orders: number;
    status: string;
    cutoffDate: string;
  }>(`/api/kpi-order-count?${params}`, { cache: 'no-store' });
}

export function deleteKpiWorkLog(id: string) {
  return request<{ deleted?: boolean }>('/api/kpi-work-logs', {
    method: 'DELETE',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id }),
  });
}
