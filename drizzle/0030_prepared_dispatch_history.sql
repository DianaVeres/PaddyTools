CREATE TABLE prepared_dispatch_history (
  id TEXT PRIMARY KEY NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('reserva', 'incidencia')),
  reference TEXT NOT NULL,
  customer TEXT NOT NULL DEFAULT '',
  units INTEGER NOT NULL,
  prepared_by TEXT NOT NULL DEFAULT '',
  prepared_at INTEGER NOT NULL,
  prepared_date TEXT NOT NULL,
  pickup_id TEXT,
  treatment TEXT NOT NULL
);
CREATE INDEX idx_prepared_dispatch_date ON prepared_dispatch_history(kind, prepared_date, prepared_at);
INSERT INTO prepared_dispatch_history (id, kind, reference, units, prepared_by, prepared_at, prepared_date, treatment)
SELECT 'kpi:' || id,
       CASE activity WHEN 'preparacion_reservas' THEN 'reserva' ELSE 'incidencia' END,
       trim(substr(notes, CASE activity WHEN 'preparacion_reservas' THEN 9 ELSE 12 END)),
       products, worker_name, created_at, work_date, 'dispatch-prepared'
FROM kpi_work_logs
WHERE orders > 0 AND products > 0 AND (
  (activity = 'preparacion_reservas' AND notes LIKE 'Reserva %') OR
  (activity = 'envio_incidencias' AND notes LIKE 'Incidencia %')
);
