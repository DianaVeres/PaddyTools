CREATE TABLE store_pickup_queue (
  id TEXT PRIMARY KEY NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('reserva','incidencia')),
  reference TEXT NOT NULL,
  customer TEXT NOT NULL,
  details TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  collected_at INTEGER
);
CREATE INDEX idx_store_pickup_queue_pending ON store_pickup_queue(kind, collected_at, reference);
