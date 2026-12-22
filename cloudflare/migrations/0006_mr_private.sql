-- Relatórios de contexto de MR; somente API administrativa autenticada.
CREATE TABLE IF NOT EXISTS mr_sync_tokens (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS mr_private_reports (
  section_key TEXT PRIMARY KEY,
  report TEXT NOT NULL,
  uploaded_by TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
