import { openLocalD1 } from "./local-d1";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ProbeResult } from "../src/probes";
import { RuntimeRepository } from "../src/repository";

describe("D1 runtime recording", () => {
  let local: Awaited<ReturnType<typeof openLocalD1>>;
  let db: D1Database;
  let repository: RuntimeRepository;

  beforeAll(async () => {
    local = await openLocalD1();
    db = local.db;
    repository = new RuntimeRepository(db);
  });

  afterAll(async () => { await local?.dispose(); });

  function observation(serviceId: string, status: ProbeResult["report"]["status"], version: string,
    detail?: Record<string, unknown>): ProbeResult {
    return {
      report: { schemaVersion: "1", serviceId, status, version, generatedAt: new Date().toISOString(),
        checks: [{ id: "endpoint", status }], public: detail },
      latencyMs: 7, errorCode: null,
    };
  }

  it("keeps all checks and one current detail, including when an upstream stops returning details", async () => {
    for (const count of [1, 2]) {
      await repository.record([observation("usage-test", "operational", "v1", { count })], "scheduled");
    }
    const history = await db.prepare("SELECT public_json, checks_json FROM runtime_samples WHERE service_id = 'usage-test'").all();
    expect(history.results).toHaveLength(2);
    expect(history.results.every((row) => row.public_json === null && String(row.checks_json).includes("endpoint"))).toBe(true);
    expect((await repository.latestRows()).find((row) => row.service_id === "usage-test")?.public).toEqual({ count: 2 });
    await repository.record([observation("usage-test", "offline", "unknown")], "scheduled");
    expect((await repository.latestRows()).find((row) => row.service_id === "usage-test")?.public).toBeNull();
    expect(await db.prepare("SELECT COUNT(*) AS n FROM runtime_current_payloads WHERE service_id = 'usage-test'").first("n")).toBe(0);
  });

  it("records a single incident and deployment across overlapping runs and two-step recovery", async () => {
    const observe = (status: ProbeResult["report"]["status"], version: string) =>
      repository.record([observation("incident-test", status, version)], "manual");
    await Promise.all([observe("offline", "v1"), observe("offline", "v1"), observe("offline", "v1")]);
    await observe("operational", "v2");
    expect((await repository.incidents()).find((incident) => incident.serviceId === "incident-test")?.resolvedAt).toBeNull();
    await observe("operational", "v2");
    const matching = (await repository.incidents()).filter((incident) => incident.serviceId === "incident-test");
    expect(matching).toHaveLength(1);
    expect(matching[0]?.resolvedAt).toBeTruthy();
    const events = await db.prepare("SELECT type FROM runtime_activities WHERE service_id = 'incident-test' ORDER BY rowid").all();
    expect(events.results.map((event) => event.type)).toEqual(["incident-opened", "deployment", "incident-resolved"]);
  });

  it("rolls back the run, samples, and public details when a later sample fails", async () => {
    const countRuns = () => db.prepare("SELECT COUNT(*) AS n FROM runtime_probe_runs").first("n");
    const before = await countRuns();
    const valid = observation("rollback-test", "operational", "v1", { test: true });
    const invalid = observation("invalid-test", "offline", "v1");
    Object.assign(invalid.report, { status: "invalid" });
    await expect(repository.record([valid, invalid], "manual")).rejects.toThrow();
    expect(await countRuns()).toBe(before);
    expect(await db.prepare("SELECT id FROM runtime_samples WHERE service_id = 'rollback-test'").first()).toBeNull();
    expect(await db.prepare("SELECT sample_id FROM runtime_current_payloads WHERE service_id = 'rollback-test'").first()).toBeNull();
  });
});
