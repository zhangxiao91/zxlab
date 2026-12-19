import test from "node:test";
import assert from "node:assert/strict";
import { onRequest } from "../functions/_middleware.js";
import worker from "./worker.mjs";
import { blogOrigin, legacyOrigin } from "./urls.mjs";

test("only old public URLs redirect, retaining the query and Unicode slugs", () => {
  for (const path of ["/", "/index.html", "/about", "/about/", "/projects", "/projects/zxlab/", "/lab/trading/", "/lab/yuzi/game/", "/status/", "/briefing/", "/notes/快与慢/"]) {
    for (const method of ["GET", "HEAD"]) {
      const request = new Request(legacyOrigin + path + "?a=1&a=2%20x", { method });
      const result = onRequest({ request });
      assert.equal(result.status, 301);
      assert.equal(result.headers.get("location"), request.url.replace(legacyOrigin, blogOrigin));
    }
  }
  const next = () => "unchanged";
  for (const url of ["https://zxai-trade.pages.dev/", blogOrigin, legacyOrigin + "/notes2",
    legacyOrigin + "/api/private/session", legacyOrigin + "/api/risk/review"]) {
    assert.equal(onRequest({ request: new Request(url), next }), "unchanged");
  }
  assert.equal(onRequest({ request: new Request(legacyOrigin, { method: "POST" }), next }), "unchanged");
});

test("the blog serves only public content without forwarding credentials", async (t) => {
  const env = { PAGES_ORIGIN: "https://zxai-trade.pages.dev" };
  const upstream = t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(url.origin, env.PAGES_ORIGIN);
    assert.equal(url.search, "");
    assert.deepEqual(init, { method: "GET", redirect: "manual" });
    return new Response("page", { headers: { "Set-Cookie": "test=1" } });
  });
  for (const path of ["/api/private/unknown", "/api/market/unknown", "/projects2",
    "/notes/%2Fapi", "/notes/../api/", "//other.example/"]) {
    assert.equal((await worker.fetch(new Request(blogOrigin + path), env)).status, 404);
  }
  assert.equal((await worker.fetch(new Request(blogOrigin, { method: "POST" }), env)).status, 405);
  assert.equal(upstream.mock.callCount(), 0);
  for (const path of ["/", "/lab/", "/status/", "/briefing/", "/notes/快与慢/", "/favicon.ico", "/_astro/site.js", "/assets/notes/x.png", "/robots.txt"]) {
    const request = new Request(blogOrigin + path + "?ref=test", { headers: { Cookie: "a=b", Authorization: "test" } });
    const response = await worker.fetch(request, env);
    assert.equal(await response.text(), "page");
    assert.equal(response.headers.has("Set-Cookie"), false);
  }
  assert.equal(upstream.mock.calls.at(-1).arguments[0].pathname, "/robots.txt");
});

test("the blog keeps slash redirects local and rejects unrelated destinations", async t => {
  const env = { PAGES_ORIGIN: "https://zxai-trade.pages.dev" };
  const request = new Request(blogOrigin + "/projects?from=notes");
  const mock = t.mock.method(globalThis, "fetch", async () => Response.redirect(env.PAGES_ORIGIN + "/projects/", 308));
  assert.equal((await worker.fetch(request, env)).headers.get("location"), blogOrigin + "/projects/?from=notes");
  for (const url of ["https://other.example/", env.PAGES_ORIGIN + "/api/"]) {
    mock.mock.mockImplementation(async () => Response.redirect(url));
    assert.equal((await worker.fetch(request, env)).status, 404);
  }
});

test("public APIs redirect only reads and forward only public market parameters", async t => {
  const path = "/api/market/bars/SSE%3A600000?interval=1d&other=drop";
  const request = new Request(legacyOrigin + path);
  const result = onRequest({ request });
  assert.equal(result.status, 308);
  assert.equal(result.headers.get("location"), blogOrigin + path);
  const env = { PAGES_ORIGIN: "https://zxai-trade.pages.dev" };
  const upstream = t.mock.method(globalThis, "fetch", async clean => {
    assert.equal(clean.url, env.PAGES_ORIGIN + path.split("&")[0]);
    assert.deepEqual([...clean.headers], [["accept", "application/json"]]);
    return Response.json({ bars: [] });
  });
  const fresh = new Request(blogOrigin + path, { headers: { Cookie: "test=1", authorization: "test" } });
  assert.equal((await worker.fetch(fresh, env)).status, 200);
  assert.equal((await worker.fetch(new Request(fresh, { method: "POST" }), env)).status, 405);
  assert.equal(upstream.mock.callCount(), 1);
});

test("private routes are unavailable in preview and reject cross-origin or anonymous calls", async t => {
  const upstream = t.mock.method(globalThis, "fetch", () => assert.fail("unexpected request"));
  for (const path of ["/api/holdings/parse-draft", "/api/risk/review", "/api/private/market-agent/ask"]) {
    for (const [origin, sender, status] of [
      ["https://preview.example", blogOrigin, 404], [blogOrigin, legacyOrigin, 403], [blogOrigin, blogOrigin, 401],
    ]) {
      const request = new Request(origin + path, { method: "POST", headers: { Origin: sender } });
      assert.equal((await worker.fetch(request, {})).status, status);
    }
  }
  assert.equal(upstream.mock.callCount(), 0);
});
