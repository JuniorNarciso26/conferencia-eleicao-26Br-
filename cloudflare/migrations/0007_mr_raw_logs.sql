-- Catálogo privado dos pacotes originais guardados no R2.
-- Uma seção/turno pode ter mais de uma versão; nunca descartar versões anteriores.
CREATE TABLE IF NOT EXISTS mr_raw_logs (
  section_key TEXT NOT NULL,
  turno INTEGER NOT NULL CHECK (turno IN (1,2)),
  sha256 TEXT NOT NULL,
  file_name TEXT NOT NULL,
  size_bytes INTEGER NOT NULL CHECK(size_bytes>0),
  object_key TEXT NOT NULL,
  manifest_sha256 TEXT NOT NULL,
  uploaded_by TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY(section_key,turno,sha256)
);
CREATE INDEX IF NOT EXISTS mr_raw_logs_section ON mr_raw_logs(section_key,turno,updated_at);
