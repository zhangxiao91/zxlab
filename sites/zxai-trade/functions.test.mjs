import assert from "node:assert/strict";
import test from "node:test";
import { onRequest as briefing } from "./functions/api/briefings/latest.js";
import { onRequest as status } from "./functions/api/public/status.js";
import { forwardTradeRequest } from "./lib/trading-relay.ts";

const origin = "https://zxai.trade";
function context(path, init = {}, env = {}) {
  return { request: new Request(origin + path, init), env };
}

test("Status returns the public measurements without upstream operational details", async () => {
  const upstream = { schemaVersion: "1", overall: { stale: true, status: "operational" },
    generatedAt: "2026-11-25T12:00:00Z",
    modules: [{ id: "runtime", status: "operational", data: { operational: 4, total: 4, devices: ["private"] } },
      { id: "memory", status: "degraded", data: { activeCount: 0, proposedCount: null, records: ["private"] } }] };
  const result = await status(context("/api/public/status", {}, {
    RUNTIME_PUBLIC_SERVICE: { fetch: async request => {
      assert.equal(request.url, "https://runtime-api.zx-dx.xyz/api/v1/public/status");
      return Response.json(upstream);
    } },
  }));
  assert.equal(result.status, 200);
  assert.deepEqual(await result.json(), {
    stale: true, status: "unknown", generatedAt: "2026-11-25T12:00:00.000Z",
    runtime: { status: "operational", observedAt: null, operational: 4, total: 4 },
    memory: { status: "degraded", observedAt: null, active: 0, proposed: null },
  });
});

test("Signal serves real issues through its service binding and rejects absent or mock issues", async () => {
  const path = "/api/briefings/latest";
  const issue = { date: "2026-11-25", dataOrigin: "real", items: [] };
  const service = { fetch: async request => {
    assert.equal(request.url, "https://signal-api.zx-dx.xyz/api/briefings/latest");
    assert.deepEqual([...request.headers], [["accept", "application/json"]]);
    return Response.json(issue);
  } };
  assert.equal((await briefing(context(path, { method: "POST" }))).status, 405);
  assert.equal((await briefing(context(path))).status, 502);
  const result = await briefing(context(path, { headers: { Cookie: "pref=1" } }, { SIGNAL_PUBLIC_SERVICE: service }));
  assert.equal(result.status, 200);
  assert.deepEqual(await result.json(), issue);
  issue.dataOrigin = "mock";
  assert.equal((await briefing(context(path, {}, { SIGNAL_PUBLIC_SERVICE: service }))).status, 502);
});

test("Trading POST routes keep ordinary signed-in actions on the same Access application", async () => {
  for (const [endpoint, path] of [["parse-draft", "/api/holdings/parse-draft"], ["review", "/api/risk/review"],
    ["market-agent", "/api/private/market-agent/ask"]]) {
    const headers = { Origin: origin, "Content-Type": "application/json", "Sec-Fetch-Site": "same-origin" };
    const rejected = await forwardTradeRequest(context(path, { method: "POST", headers }), endpoint);
    assert.equal(rejected.status, 401);
    const response = await forwardTradeRequest(context(path, { method: "POST", body: "{}", headers: {
      ...headers, "cf-access-jwt-assertion": "test-session", Cookie: "ui=compact",
    } }), endpoint, {
      verifyAccess: async () => ({ sub: "test-member", email: "member@example.test" }),
      fetcher: async (url, init) => {
        assert.equal(url.href, "https://beta.zxlab.pages.dev" + path);
        assert.equal(init.redirect, "manual");
        assert.deepEqual([...init.headers], [["accept", "application/json"], ["content-type", "application/json"], ["cookie", "CF_Authorization=test-session"]]);
        assert.equal(await new Response(init.body).text(), "{}");
        return Response.json({ ok: true }, { headers: { "set-cookie": "upstream=1" } });
      },
    });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("set-cookie"), null);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
  }
});

test("A preview hostname cannot initiate a signed-in production review", async () => {
  const result = await forwardTradeRequest({
    request: new Request("https://preview.example.test/api/risk/review", { method: "POST" }), env: {},
  }, "review");
  assert.equal(result.status, 404);
});

test("The fixed private upstream's login redirect returns a new local login prompt", async () => {
  const result = await forwardTradeRequest(context("/api/private/market-agent/profile", {
    headers: { "cf-access-jwt-assertion": "test-session" },
  }), "market-agent", {
    verifyAccess: async () => ({ sub: "test-member", email: "member@example.test" }),
    fetcher: async () => Response.redirect("https://example.cloudflareaccess.com/", 302),
  });
  assert.equal(result.status, 401);
  assert.equal(result.headers.get("location"), null);
  assert.equal((await result.json()).error.code, "ACCESS_REQUIRED");
});

test("The isolated preview reader serves the three public data types without forwarding viewer credentials", async () => {
  const { readPublicPreview, readerOrigin } = await import("./lib/public-preview.ts");
  const { default: reader } = await import("./preview-reader/worker.ts");
  const routes = [
    { path: "/api/briefings/latest", binding: "SIGNAL_PUBLIC_SERVICE", expected: "https://signal-api.zx-dx.xyz/api/briefings/latest", data: {date: "2026-11-25", dataOrigin: "real", items: []} },
    { path: "/api/public/status", binding: "RUNTIME_PUBLIC_SERVICE", expected: "https://runtime-api.zx-dx.xyz/api/v1/public/status", data: {schemaVersion: "1", overall: {stale: true}, modules: [], internal: "hidden"} },
    { path: "/api/market/bars/SSE%3A600000?interval=1d", binding: "RISK_MARKET", expected: "https://risk-market.internal/api/market/bars/SSE%3A600000?interval=1d", data: {bars: []} },
  ];
  for (const host of ["zxai-pr-preview.pages.dev", "pr-17.zxai-pr-preview.pages.dev", "bb920f.zxai-pr-preview.pages.dev"]) {
    for (const {path, binding, expected, data} of routes) {
      const source = new URL("https://" + host + path);
      source.searchParams.set("authorization", "not-forwarded");
      const request = new Request(source, {headers: {Cookie: "pref=1", Authorization: "not-forwarded"}});
      const verifyRequest = (upstream, address) => {
        assert.equal(upstream.url, address);
        assert.equal(upstream.method, "GET");
        assert.equal(upstream.redirect, "manual");
        assert.deepEqual([...upstream.headers], [["accept", "application/json"]]);
      };
      const service = {fetch: async upstream => {
        verifyRequest(upstream, expected);
        return Response.json(data, {headers: {"set-cookie": "must-not-pass=1"}});
      }};
      const zxaiPublicReader = {fetch: async incoming => {
        verifyRequest(incoming, readerOrigin + path);
        return reader.fetch(incoming, {[binding]: service});
      }};
      const result = await readPublicPreview(request, { ZXAI_PUBLIC_READER: zxaiPublicReader });
      assert.equal(result.status, 200);
      assert.equal(result.headers.get("set-cookie"), null);
      const publicData = await result.json();
      if (binding === "RUNTIME_PUBLIC_SERVICE") {
        assert.deepEqual(Object.keys(publicData).sort(), ["generatedAt","memory","runtime","stale","status"]);
      } else {
        assert.deepEqual(publicData, data);
      }
    }
  }
});

test("The reader cannot act on private or mutating requests, and does not follow redirects", async () => {
  const {default: reader} = await import("./preview-reader/worker.ts");
  const {readPublicPreview, readerOrigin} = await import("./lib/public-preview.ts");
  const noBindings = {};
  const req = (path, method = "GET") => new Request(readerOrigin + path, {method});
  assert.equal((await reader.fetch(req("/api/private/market-agent/profile"), noBindings)).status,404);
  assert.equal((await reader.fetch(req("/api/market/bars/x%2Fprivate"), noBindings)).status,404);
  assert.equal((await reader.fetch(req("/api/briefings/latest","POST"), noBindings)).status,405);
  assert.equal((await reader.fetch(new Request("https://other.test/api/public/status"), noBindings)).status,404);
  assert.equal((await reader.fetch(req("/api/market/status"), noBindings)).status,502);
  assert.equal((await reader.fetch(req("/api/market/status"), {RISK_MARKET:{fetch:async()=>Response.redirect("https://example.test",302)}})).status,502);
  assert.equal((await readPublicPreview(new Request("https://pr.zxai-pr-preview.pages.dev/api/public/status"), noBindings)).status,502);
  assert.equal(await readPublicPreview(new Request("https://zxai.trade/api/public/status"), noBindings), undefined);
  assert.equal(await readPublicPreview(new Request("https://other.pages.dev/api/public/status"), noBindings), undefined);
});
