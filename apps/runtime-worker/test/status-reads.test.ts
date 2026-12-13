import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import worker from "../src/index";
import { RuntimeRepository } from "../src/repository";
import * as probes from "../src/probes";

describe("status reads", () => {
  let sql: DatabaseSync;
  let env: Env;
  let queries: string[];

  beforeEach(() => {
    sql = new DatabaseSync(":memory:");
    for (const name of ["0001_runtime_control_plane.sql", "0003_runtime_current_payloads.sql"]) {
      sql.exec(readFileSync(new URL(`../migrations/${name}`, import.meta.url), "utf8"));
    }
    sql.exec("INSERT INTO runtime_probe_runs VALUES ('run', '2026-01-01', '2026-01-01', 'manual', 'completed')");
    queries = [];
    env = {
      DB: {
        prepare(statement: string) {
          queries.push(statement);
          return { all: async () => ({ results: sql.prepare(statement).all() }) };
        },
      },
      RUNTIME_ALLOWED_ORIGINS: "",
      ZX_RUNTIME_SERVICE_TOKEN: "test-token",
    } as unknown as Env;
  });

  afterEach(() => sql.close());

  function sample(id: string, service: string, observed: string, payload: string | null) {
    sql.prepare(`INSERT INTO runtime_samples VALUES (?, 'run', ?, 'operational', ?, ?, 15, NULL, '[]', ?)`)
      .run(id, service, id, observed, payload);
  }

  it("seeks each service's newest sample, preserving legacy details and insertion order on a tie", async () => {
    const instant = "2026-01-01T00:00:00Z";
    sample("first", "signal", instant, '{"old":true}');
    sample("last", "signal", instant, null);
    sample("recent", "custom-service", instant, '{"legacy":true}');
    sample("late-insert", "custom-service", "2025-12-01", null);
    sample("none", "market", instant, null);
    sql.prepare("INSERT INTO runtime_current_payloads VALUES (?, ?, ?)").run("signal", "last", '{"active":2}');
    sql.prepare("INSERT INTO runtime_current_payloads VALUES (?, ?, ?)").run("custom-service", "late-insert", '{"wrong":true}');
    sql.prepare("INSERT INTO runtime_current_payloads VALUES (?, ?, ?)").run("market", "previous", '{"wrong":true}');
    const rows = await new RuntimeRepository(env.DB).latestRows();
    expect(rows.map(row => [row.service_id, row.version, row.public])).toEqual([
      ["custom-service", "recent", { legacy: true }],
      ["market", "none", null],
      ["signal", "last", { active: 2 }],
    ]);
    const plan = sql.prepare("EXPLAIN QUERY PLAN " + queries[0]).all().map(row => String(row.detail)).join("\n");
    expect(plan).toContain("service_id>?");
    expect(plan).toContain("service_id=?");
    expect(plan).not.toMatch(/SCAN (?:runtime_samples|next|candidate|sample)\b/);
  });

  it("serves concurrent empty public reads as stale without probing or writing", async () => {
    const get = () => worker.fetch(new Request("https://runtime.test/api/v1/public/status"), env);
    const responses = await Promise.all([get(), get()]);
    for (const response of responses) {
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({ overall: { status: "unknown", stale: true } });
    }
    expect(queries).toHaveLength(4);
    expect(queries.filter(q => q.includes("runtime_samples"))).toHaveLength(2);
    expect(queries.every(q => !/\b(?:INSERT|UPDATE|DELETE)\b/i.test(q))).toBe(true);
  });

  it("reads samples once for a populated, authenticated overview", async () => {
    sample("v1", "signal", "2026-01-01T00:00:00Z", '{"memory":{"activeCount":2}}');
    const request = new Request("https://runtime.test/api/v1/private/overview", {
      headers: { Authorization: "Bearer test-token" },
    });
    const response = await worker.fetch(request, env);
    expect(response.status).toBe(200);
    const data = await response.json() as { snapshot: { modules: unknown[] }; services: unknown[] };
    expect(data.snapshot.modules).toContainEqual(expect.objectContaining({ id: "memory", data: { activeCount: 2 } }));
    expect(data.services).toContainEqual(expect.objectContaining({ serviceId: "signal", version: "v1" }));
    expect(queries.filter(q => q.includes("runtime_samples"))).toHaveLength(1);
  });
});

describe("scheduled status maintenance", () => {
  afterEach(() => vi.restoreAllMocks());

  async function scheduled(cron: string, isoTime: string) {
    const pending: Promise<unknown>[] = [];
    await worker.scheduled({ cron, scheduledTime: Date.parse(isoTime) } as ScheduledController, {} as Env,
      { waitUntil: (task: Promise<unknown>) => pending.push(task) } as unknown as ExecutionContext);
    await Promise.all(pending);
  }

  it("collects each minute and cleans once on a ten-minute boundary, even after a failed write", async () => {
    vi.spyOn(probes, "runAllProbes").mockResolvedValue([]);
    const record = vi.spyOn(RuntimeRepository.prototype, "record").mockResolvedValue("00000000-0000-4000-8000-000000000001");
    const purge = vi.spyOn(RuntimeRepository.prototype, "purge").mockResolvedValue([]);
    await scheduled("* * * * *", "2026-12-08T03:29:00Z");
    expect(purge).not.toHaveBeenCalled();
    record.mockRejectedValueOnce(new Error("at capacity"));
    await expect(scheduled("* * * * *", "2026-12-08T03:30:00Z")).rejects.toThrow("at capacity");
    expect(purge).toHaveBeenCalledOnce();
    expect(purge).toHaveBeenCalledWith("2026-11-08T03:30:00.000Z", "2026-06-11T03:30:00.000Z");
    expect(record).toHaveBeenCalledTimes(2);
  });

  it("retains the dedicated daily cleanup without starting another collection", async () => {
    const collect = vi.spyOn(probes, "runAllProbes").mockResolvedValue([]);
    const purge = vi.spyOn(RuntimeRepository.prototype, "purge").mockResolvedValue([]);
    await scheduled("17 3 * * *", "2026-12-08T03:17:00Z");
    expect(collect).not.toHaveBeenCalled();
    expect(purge).toHaveBeenCalledOnce();
  });
});
