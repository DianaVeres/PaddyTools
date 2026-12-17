CREATE TABLE kpi_maintenance_timers (
  worker_email TEXT PRIMARY KEY NOT NULL,
  id TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  work_date TEXT NOT NULL,
  started_clock TEXT NOT NULL
);
