import { env } from 'cloudflare:workers';
import { kpiWorkLogDetails } from '@/lib/kpi-work-log';

export type MaintenanceTimer = {
  id: string;
  activity: 'mantenimiento';
  startedIso: string;
};

const workDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit',
});
const clock = new Intl.DateTimeFormat('es-ES', {
  timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

export async function getMaintenanceTimer(email: string): Promise<MaintenanceTimer | null> {
  const row = await env.DB.prepare('SELECT id, started_at FROM kpi_maintenance_timers WHERE worker_email = ?')
    .bind(email).first<{ id: string; started_at: number }>();
  return row ? { id: row.id, activity: 'mantenimiento', startedIso: new Date(row.started_at).toISOString() } : null;
}

export async function startMaintenanceTimer(
  email: string, tokenHash: string, id: string, started = new Date(),
) {
  await env.DB.prepare(`INSERT INTO kpi_maintenance_timers (worker_email, id, started_at, work_date, started_clock)
    SELECT u.email, ?, ?, ?, ? FROM auth_sessions s JOIN auth_users u ON u.email = s.user_email
    WHERE s.token_hash = ? AND s.expires_at > ? AND u.active = 1 AND u.email = ?
      AND NOT EXISTS (SELECT 1 FROM kpi_work_logs WHERE id = ?)
    ON CONFLICT(worker_email) DO NOTHING`)
    .bind(id, started.getTime(), workDate.format(started), clock.format(started), tokenHash, Date.now(), email, id).run();
  return getMaintenanceTimer(email);
}

export function finishMaintenanceTimerStatements(
  tokenHash: string, timerId: string | null = null, input: Record<string, unknown> = {},
) {
  const ended = new Date();
  const endedAt = ended.getTime();
  const { orders, products, packingLists, notes } = kpiWorkLogDetails(input);
  const matchingTimer = `t.worker_email = u.email AND s.token_hash = ? AND s.expires_at > ?
    AND u.active = 1 AND (? IS NULL OR t.id = ?)`;
  const matchParameters = [tokenHash, endedAt, timerId, timerId];

  // El registro y la retirada del contador se ejecutan juntos para evitar duplicados.
  return [
    env.DB.prepare(`INSERT INTO kpi_work_logs
      (id, work_date, worker_email, worker_name, activity, started_at, ended_at, minutes, orders, products, packing_lists, notes, created_at)
      SELECT t.id, t.work_date, t.worker_email, u.display_name, 'mantenimiento', t.started_clock, ?,
        MAX(1, CAST((? - t.started_at + 59999) / 60000 AS INTEGER)), ?, ?, ?, ?, ?
      FROM auth_sessions s JOIN auth_users u ON u.email = s.user_email
      JOIN kpi_maintenance_timers t ON t.worker_email = u.email WHERE ${matchingTimer}
      ON CONFLICT(id) DO NOTHING`)
      .bind(clock.format(ended), endedAt, orders, products, packingLists, notes, endedAt, ...matchParameters),
    env.DB.prepare(`DELETE FROM kpi_maintenance_timers AS t WHERE EXISTS (
      SELECT 1 FROM auth_sessions s JOIN auth_users u ON u.email = s.user_email WHERE ${matchingTimer}
    )`).bind(...matchParameters),
  ];
}

export async function finishMaintenanceTimer(email: string, tokenHash: string, id: string, input: Record<string, unknown>) {
  await env.DB.batch(finishMaintenanceTimerStatements(tokenHash, id, input));
  return getMaintenanceTimer(email);
}
