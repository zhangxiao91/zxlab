CREATE INDEX idx_runtime_samples_run ON runtime_samples(run_id);
CREATE INDEX idx_runtime_probe_runs_retention ON runtime_probe_runs(COALESCE(completed_at, started_at));
CREATE INDEX idx_runtime_incidents_resolved ON runtime_incidents(resolved_at) WHERE resolved_at IS NOT NULL;

-- Old runs can still own a service's last sample. Walk bounded pages of runs
-- so these parents cannot block orphaned runs further along in the index.
CREATE TABLE runtime_retention_cursor (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  after_time TEXT NOT NULL,
  after_rowid INTEGER NOT NULL
);
INSERT INTO runtime_retention_cursor VALUES (1, '', 0);
