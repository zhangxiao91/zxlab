import { openLocalD1 } from "./local-d1";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { RuntimeRepository } from "../src/repository";

const old = "2026-01-01T00:00:00.000Z";
const cutoff = "2026-02-01T00:00:00.000Z";
const fresh = "2026-03-01T00:00:00.000Z";

describe("D1 runtime retention", () => {
  let local: Awaited<ReturnType<typeof openLocalD1>>;
  let db: D1Database;

  beforeAll(async () => {
    local = await openLocalD1();
    db = local.db;
  });

  afterAll(async () => { await local?.dispose(); });

  it("bounds each sweep and advances past retained parents and unfinished historical runs", async () => {
    // Forty stopped services fill an entire run batch with protected parents.
    const numbers = "WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i < ?)";
    const runs = "INSERT INTO runtime_probe_runs (id, started_at, completed_at, trigger, status)";
    const samples = "INSERT INTO runtime_samples (id, run_id, service_id, status, version, observed_at, latency_ms, checks_json)";
    await db.batch([
      db.prepare(numbers + ` ${runs} SELECT 'p-'||i, ?, ?, 'scheduled', 'completed' FROM n`).bind(40, old, old),
      db.prepare(numbers + ` ${samples} SELECT 's-'||i, 'p-'||i, 'stopped-'||i, 'operational', 'v1', ?, 1, '[]' FROM n`).bind(40, old),
      db.prepare(runs + ` VALUES ('abandoned', ?, NULL, 'scheduled', 'running'),
        ('old', ?, ?, 'scheduled', 'completed'), ('fresh', ?, NULL, 'manual', 'running'),
        ('completed-recently', ?, ?, 'scheduled', 'completed')`).bind(old, old, old, fresh, old, fresh),
      db.prepare(numbers + ` ${samples} SELECT 'hot-'||i, 'old', 'hot', 'operational', 'v1', ?, 1, '[]' FROM n`).bind(140, old),
      db.prepare(samples + ` VALUES ('edge','fresh','hot','operational','v2',?,1,'[]'),
        ('tie-winner','p-1','stopped-1','operational','v2',?,1,'[]')`).bind(cutoff, old),
      db.prepare(numbers + ` INSERT INTO runtime_incidents
        SELECT 'i-'||i,'hot','offline',?,?,'operational' FROM n`).bind(130, old, old),
      db.prepare("INSERT INTO runtime_incidents VALUES ('open','hot','offline',?,NULL,'offline'), ('edge','hot','offline',?,?,'operational')").bind(old, old, cutoff),
      db.prepare(numbers + ` INSERT INTO runtime_activities
        SELECT 'a-'||i,'deployment','hot','test','operational',? FROM n`).bind(130, old),
      db.prepare("INSERT INTO runtime_activities VALUES ('edge','deployment','hot','test','operational',?)").bind(cutoff),
    ]);

    const repo = new RuntimeRepository(db);
    const count = (table: string) => db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first<number>("n");
    await repo.purge(cutoff, cutoff);
    expect(await count("runtime_samples")).toBe(182 - 120);
    expect(await count("runtime_activities")).toBe(11);
    expect(await count("runtime_incidents")).toBe(12);

    for (let i = 0; i < 5; i++) await repo.purge(cutoff, cutoff);
    expect(await count("runtime_samples")).toBe(41);
    expect(await count("runtime_incidents")).toBe(2);
    expect(await count("runtime_activities")).toBe(1);
    expect(await db.prepare("SELECT id FROM runtime_samples WHERE service_id='stopped-1'").first("id")).toBe("tie-winner");
    expect(await db.prepare("SELECT id FROM runtime_samples WHERE service_id='hot'").first("id")).toBe("edge");
    expect(await count("runtime_probe_runs")).toBe(42);
    const survivors = await db.prepare("SELECT id FROM runtime_probe_runs WHERE id NOT LIKE 'p-%' ORDER BY id").all<{id: string}>();
    expect(survivors.results.map((row) => row.id)).toEqual(["completed-recently", "fresh"]);
    expect((await db.prepare("PRAGMA foreign_key_check").all()).results).toEqual([]);
  });
});
