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

test("The zero-binding PR project reads public data from a fixed origin with no viewer credentials", async () => {
  const { readPublicPreview } = await import("./lib/public-preview.ts");
  for (const hostname of ["zxai-pr-preview.pages.dev", "pr-17.zxai-pr-preview.pages.dev", "bb920f.zxai-pr-preview.pages.dev"]) {
    for (const path of ["/api/briefings/latest", "/api/public/status", "/api/market/bars/SSE%3A600000?interval=1d"]) {
      const request = new Request("https://" + hostname + path, { headers: { Cookie: "pref=1", Authorization: "test" } });
      const reply = await readPublicPreview(request, async (url, init) => {
        assert.equal(url.href, "https://zxai.trade" + path);
        assert.equal(init.credentials, undefined);
        assert.equal(init.redirect, "manual");
        assert.deepEqual(init.headers, { Accept: "application/json" });
        return Response.json({ available: true }, { headers: { "set-cookie": "other=1" } });
      });
      assert.equal(reply.status, 200);
      assert.equal(reply.headers.get("set-cookie"), null);
    }
  }
  const unexpected = async () => assert.fail("Unexpected upstream call");
  assert.equal(await readPublicPreview(new Request("https://zxai.trade/api/public/status"), unexpected), undefined);
  assert.equal(await readPublicPreview(new Request("https://other.pages.dev/api/public/status"), unexpected), undefined);
  assert.equal((await readPublicPreview(new Request("https://zxai-pr-preview.pages.dev/api/private/session"), unexpected)).status, 404);
  assert.equal((await readPublicPreview(new Request("https://zxai-pr-preview.pages.dev/api/market/status", {method: "POST"}), unexpected)).status, 405);
});
