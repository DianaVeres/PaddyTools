CREATE TABLE inventory_stm_reference (
  session_id TEXT PRIMARY KEY NOT NULL REFERENCES inventory_sessions(id) ON DELETE CASCADE,
  stock_json TEXT NOT NULL,
  imported_at TEXT NOT NULL
);
