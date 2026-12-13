import type { HealthState, PublicActivity, RuntimeIncident, RuntimeServiceSnapshot } from "@zxlab/runtime-schema";
import type { ProbeResult } from "./probes";

interface SampleRow { service_id: string; status: HealthState; version: string; observed_at: string; latency_ms: number; error_code: string | null; checks_json: string; public_json: string | null; }

export class RuntimeRepository {
  constructor(private readonly db: D1Database) {}

  async record(results: ProbeResult[], trigger: string) {
    const runId = crypto.randomUUID();
    // D1 serializes batches. Take the timestamp in the database so overlapping
    // scheduled and manual runs also agree on which sample is the latest.
    const now = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";
    const statements = [
      this.db.prepare(`INSERT INTO runtime_probe_runs (id, started_at, trigger, status)
        VALUES (?, ${now}, ?, 'running')`).bind(runId, trigger),
    ];
    for (const result of results) statements.push(...this.sampleStatements(runId, result));
    statements.push(this.db.prepare(`UPDATE runtime_probe_runs SET completed_at = ${now},
      status = 'completed' WHERE id = ?`).bind(runId));
    await this.db.batch(statements);
    return runId;
  }

  private sampleStatements(runId: string, result: ProbeResult) {
    const { serviceId, status, version, checks } = result.report;
    const sampleId = crypto.randomUUID();
    const observedAt = "(SELECT started_at FROM runtime_probe_runs WHERE id = ?1)";
    const previous = `FROM runtime_samples WHERE service_id = ?2
      ORDER BY observed_at DESC, rowid DESC LIMIT 1`;
    const openIncident = `FROM runtime_incidents WHERE service_id = ?2
      AND resolved_at IS NULL ORDER BY opened_at DESC LIMIT 1`;
    const statements = [];
    if (version !== "unknown") {
      statements.push(this.db.prepare(`INSERT INTO runtime_activities
        (id, type, service_id, title, status, created_at)
        SELECT ?3, 'deployment', ?2, ?4, 'operational', ${observedAt}
        WHERE (SELECT NULLIF(version, '') ${previous}) <> ?5`).bind(
        runId, serviceId, crypto.randomUUID(), `${serviceId} deployed ${version}`, version));
    }

    // Evaluate transitions against the previous committed sample, before the
    // new sample is inserted. Both the event and the incident commit together.
    if (status === "operational") {
      const recovered = `(SELECT status ${previous}) = 'operational'`;
      statements.push(
        this.db.prepare(`INSERT INTO runtime_activities (id, type, service_id, title, status, created_at)
          SELECT ?3, 'incident-resolved', ?2, ?4, 'operational', ${observedAt}
          WHERE EXISTS (SELECT 1 ${openIncident}) AND ${recovered}`)
          .bind(runId, serviceId, crypto.randomUUID(), `${serviceId} recovered`),
        this.db.prepare(`UPDATE runtime_incidents SET last_status = 'operational',
          resolved_at = CASE WHEN ${recovered} THEN ${observedAt} END
          WHERE id = (SELECT id ${openIncident}) AND (last_status <> 'operational' OR ${recovered})`)
          .bind(runId, serviceId),
      );
    } else {
      const severity = status === "offline" ? "offline" : "degraded";
      const incidentId = crypto.randomUUID();
      statements.push(
        this.db.prepare(`INSERT INTO runtime_incidents (id, service_id, severity, opened_at, last_status)
          SELECT ?3, ?2, ?4, ${observedAt}, ?5
          WHERE (SELECT status ${previous}) <> 'operational' AND NOT EXISTS (SELECT 1 ${openIncident})`)
          .bind(runId, serviceId, incidentId, severity, status),
        this.db.prepare(`INSERT INTO runtime_activities (id, type, service_id, title, status, created_at)
          SELECT ?3, 'incident-opened', ?2, ?4, ?5, ${observedAt}
          WHERE EXISTS (SELECT 1 FROM runtime_incidents WHERE id = ?6)`)
          .bind(runId, serviceId, crypto.randomUUID(), `${serviceId} entered ${severity}`, status, incidentId),
        this.db.prepare(`UPDATE runtime_incidents SET last_status = ?1
          WHERE id = (SELECT id ${openIncident}) AND last_status <> ?1`).bind(status, serviceId),
      );
    }

    statements.push(this.db.prepare(`INSERT INTO runtime_samples
      (id, run_id, service_id, status, version, observed_at, latency_ms, error_code, checks_json)
      VALUES (?3, ?1, ?2, ?4, ?5, ${observedAt}, ?6, ?7, ?8)`).bind(
      runId, serviceId, sampleId, status, version, result.latencyMs, result.errorCode, JSON.stringify(checks)));
    if (result.report.public) {
      statements.push(this.db.prepare(`INSERT INTO runtime_current_payloads (service_id, sample_id, public_json)
        VALUES (?, ?, ?) ON CONFLICT(service_id) DO UPDATE SET
        sample_id = excluded.sample_id, public_json = excluded.public_json`)
        .bind(serviceId, sampleId, JSON.stringify(result.report.public)));
    } else {
      statements.push(this.db.prepare("DELETE FROM runtime_current_payloads WHERE service_id = ?").bind(serviceId));
    }
    return statements;
  }

  async latestRows(): Promise<Array<SampleRow & { public: Record<string, unknown> | null }>> {
    // Walk distinct service IDs through the (service_id, observed_at) index.
    // GROUP BY service_id would visit the entire sample history on every read.
    const rows = await this.db.prepare(`
      WITH RECURSIVE services(service_id) AS (
        SELECT MIN(service_id) FROM runtime_samples
        UNION ALL
        SELECT (SELECT MIN(next.service_id) FROM runtime_samples AS next WHERE next.service_id > services.service_id)
        FROM services WHERE service_id IS NOT NULL
      )
      SELECT sample.service_id, sample.status, sample.version, sample.observed_at, sample.latency_ms,
             sample.error_code, sample.checks_json, COALESCE(payload.public_json, sample.public_json) AS public_json
      FROM services
      JOIN runtime_samples AS sample ON sample.rowid = (
        SELECT candidate.rowid FROM runtime_samples AS candidate
        WHERE candidate.service_id = services.service_id
        ORDER BY candidate.observed_at DESC, candidate.rowid DESC LIMIT 1
      )
      LEFT JOIN runtime_current_payloads AS payload ON payload.service_id = sample.service_id AND payload.sample_id = sample.id
      ORDER BY sample.service_id
    `).all<SampleRow>();
    return rows.results.map((row) => ({ ...row, public: row.public_json ? JSON.parse(row.public_json) as Record<string, unknown> : null }));
  }

  async services(rows?: SampleRow[]): Promise<RuntimeServiceSnapshot[]> {
    return (rows ?? await this.latestRows()).map((row) => ({ serviceId: row.service_id, status: row.status, version: row.version, observedAt: row.observed_at, latencyMs: row.latency_ms, errorCode: row.error_code, checks: JSON.parse(row.checks_json) }));
  }

  async activities(): Promise<PublicActivity[]> {
    const rows = await this.db.prepare("SELECT id, type, title, status, created_at FROM runtime_activities ORDER BY created_at DESC LIMIT 20").all<{ id: string; type: PublicActivity["type"]; title: string; status: HealthState; created_at: string }>();
    return rows.results.map((row) => ({ id: row.id, type: row.type, title: row.title, status: row.status, createdAt: row.created_at }));
  }

  async incidents(): Promise<RuntimeIncident[]> {
    const rows = await this.db.prepare("SELECT id, service_id, severity, opened_at, resolved_at, last_status FROM runtime_incidents ORDER BY opened_at DESC LIMIT 100").all<{ id: string; service_id: string; severity: RuntimeIncident["severity"]; opened_at: string; resolved_at: string | null; last_status: HealthState }>();
    return rows.results.map((row) => ({ id: row.id, serviceId: row.service_id, severity: row.severity, openedAt: row.opened_at, resolvedAt: row.resolved_at, lastStatus: row.last_status }));
  }

  async purge(beforeSamples: string, beforeIncidents: string) {
    const runLimit = 32;
    const cursor = await this.db.prepare("SELECT after_time, after_rowid FROM runtime_retention_cursor WHERE id = 1")
      .first<{ after_time: string; after_rowid: number }>();
    if (!cursor) throw new Error("Missing Runtime retention cursor");
    const runs = await this.db.prepare(`
      SELECT id, rowid AS run_rowid, COALESCE(completed_at, started_at) AS run_time
      FROM runtime_probe_runs
      WHERE COALESCE(completed_at, started_at) >= ?1
        AND (COALESCE(completed_at, started_at), rowid) > (?1, ?2)
        AND COALESCE(completed_at, started_at) < ?3
      ORDER BY COALESCE(completed_at, started_at), rowid LIMIT ?4
    `).bind(cursor.after_time, cursor.after_rowid, beforeSamples, runLimit).all<{ id: string; run_rowid: number; run_time: string }>();
    const last = runs.results.length === runLimit ? runs.results.at(-1) : undefined;

    return this.db.batch([
      // Seek to the next service in the existing (service_id, observed_at) index;
      // SELECT DISTINCT/GROUP BY would visit the entire sample history each tick.
      this.db.prepare(`
        WITH RECURSIVE services(service_id) AS (
          SELECT MIN(service_id) FROM runtime_samples
          UNION ALL
          SELECT (SELECT MIN(s.service_id) FROM runtime_samples s WHERE s.service_id > services.service_id)
          FROM services WHERE services.service_id IS NOT NULL
        )
        DELETE FROM runtime_samples WHERE rowid IN (
          SELECT s.rowid FROM services CROSS JOIN runtime_samples s
          WHERE s.service_id = services.service_id AND s.observed_at < ?
            AND s.rowid <> (
              SELECT newest.rowid FROM runtime_samples newest WHERE newest.service_id = services.service_id
              ORDER BY newest.observed_at DESC, newest.rowid DESC LIMIT 1
            )
          LIMIT 120
        )
      `).bind(beforeSamples),
      this.db.prepare(`
        DELETE FROM runtime_probe_runs WHERE id IN (SELECT value FROM json_each(?))
          AND COALESCE(completed_at, started_at) < ?
          AND NOT EXISTS (SELECT 1 FROM runtime_samples WHERE run_id = runtime_probe_runs.id)
      `).bind(JSON.stringify(runs.results.map((run) => run.id)), beforeSamples),
      this.db.prepare(`
        UPDATE runtime_retention_cursor SET after_time = ?1, after_rowid = ?2
        WHERE id = 1 AND (after_time, after_rowid) = (?3, ?4) AND (after_time, after_rowid) <> (?1, ?2)
      `).bind(last?.run_time ?? "", last?.run_rowid ?? 0, cursor.after_time, cursor.after_rowid),
      this.db.prepare(`
        DELETE FROM runtime_incidents WHERE rowid IN (
          SELECT rowid FROM runtime_incidents WHERE resolved_at < ? ORDER BY resolved_at LIMIT 120
        )
      `).bind(beforeIncidents),
      this.db.prepare(`
        DELETE FROM runtime_activities WHERE rowid IN (
          SELECT rowid FROM runtime_activities WHERE created_at < ? ORDER BY created_at LIMIT 120
        )
      `).bind(beforeIncidents),
    ]);
  }
}
