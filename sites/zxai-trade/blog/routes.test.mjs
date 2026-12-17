import test from "node:test";
import assert from "node:assert/strict";
import { onRequest } from "../functions/_middleware.js";
import worker from "./worker.mjs";
import { blogOrigin, serviceOrigin } from "./urls.mjs";

test("only old public URLs redirect, retaining the query and Unicode slugs", () => {
  for (const path of ["/", "/index.html", "/about", "/about/", "/projects", "/projects/zxlab/", "/notes/快与慢/"]) {
    for (const method of ["GET", "HEAD"]) {
      const request = new Request(serviceOrigin + path + "?a=1&a=2%20x", { method });
      const result = onRequest({ request });
      assert.equal(result.status, 301);
      assert.equal(result.headers.get("location"), request.url.replace(serviceOrigin, blogOrigin));
    }
  }
  const next = () => "unchanged";
  for (const url of ["https://zxai-trade.pages.dev/", blogOrigin, serviceOrigin + "/notes2",
    serviceOrigin + "/lab/trading/", serviceOrigin + "/api/public/status"]) {
    assert.equal(onRequest({ request: new Request(url), next }), "unchanged");
  }
  assert.equal(onRequest({ request: new Request(serviceOrigin, { method: "POST" }), next }), "unchanged");
});

test("the blog serves only public content without forwarding credentials", async (t) => {
  const env = { PAGES_ORIGIN: "https://zxai-trade.pages.dev" };
  const upstream = t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(url.origin, env.PAGES_ORIGIN);
    assert.equal(url.search, "");
    assert.deepEqual(init, { method: "GET", redirect: "manual" });
    return new Response("page", { headers: { "Set-Cookie": "test=1" } });
  });
  for (const path of ["/lab/", "/api/public/status", "/status/", "/briefing/", "/projects2",
    "/notes/%2Fapi", "/notes/../api/", "//other.example/"]) {
    assert.equal((await worker.fetch(new Request(blogOrigin + path), env)).status, 404);
  }
  assert.equal((await worker.fetch(new Request(blogOrigin, { method: "POST" }), env)).status, 405);
  assert.equal(upstream.mock.callCount(), 0);
  for (const path of ["/", "/notes/快与慢/", "/favicon.ico", "/_astro/site.js", "/assets/notes/x.png", "/robots.txt"]) {
    const request = new Request(blogOrigin + path + "?ref=test", { headers: { Cookie: "a=b", Authorization: "test" } });
    const response = await worker.fetch(request, env);
    assert.equal(await response.text(), "page");
    assert.equal(response.headers.has("Set-Cookie"), false);
  }
  assert.equal(upstream.mock.calls.at(-1).arguments[0].pathname, "/blog-robots.txt");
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
