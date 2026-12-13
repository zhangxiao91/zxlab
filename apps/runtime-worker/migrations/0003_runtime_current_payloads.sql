-- History retains health, version, latency, error and individual checks.
-- The status API only serves the most recent public detail for each service.
CREATE TABLE runtime_current_payloads (
  service_id TEXT PRIMARY KEY,
  sample_id TEXT NOT NULL,
  public_json TEXT NOT NULL
);
