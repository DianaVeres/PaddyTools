ALTER TABLE auth_sessions ADD COLUMN operator_email TEXT;
CREATE TABLE store_operators (
  email TEXT PRIMARY KEY NOT NULL,
  display_name TEXT NOT NULL,
  name_key TEXT NOT NULL UNIQUE
);
