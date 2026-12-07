// ../../functions/_lib/market/proxy.ts
var DEFAULT_UPSTREAM = "https://zxlab-risk-market.zhangxiao9118.workers.dev";
var publicMarketPath = /^\/api\/market\/(?:snapshot|quotes|providers|status|news|announcements|bars\/[^/]+)$/;
var RESPONSE_HEADERS = ["content-type", "cache-control", "etag", "last-modified"];
function json(data, status) {
  return Response.json(data, {
    status,
    headers: {
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer"
    }
  });
}
async function proxyRiskMarket(context) {
  const requestId = crypto.randomUUID();
  if (context.request.method !== "GET") {
    return json({ error: { code: "METHOD_NOT_ALLOWED", message: "\u884C\u60C5\u4EE3\u7406\u4EC5\u652F\u6301 GET" }, requestId }, 405);
  }
  const incoming = new URL(context.request.url);
  if (!publicMarketPath.test(incoming.pathname)) {
    return json({ error: { code: "INVALID_MARKET_ROUTE", message: "\u4E0D\u652F\u6301\u7684\u884C\u60C5\u8DEF\u5F84" }, requestId }, 404);
  }
  const upstreamBase = context.env.RISK_MARKET_API_URL?.trim() || DEFAULT_UPSTREAM;
  const upstream = new URL(`${incoming.pathname}${incoming.search}`, `${upstreamBase.replace(/\/$/, "")}/`);
  const headers = new Headers({ accept: "application/json" });
  const request = new Request(upstream, { method: "GET", headers, signal: AbortSignal.timeout(15e3) });
  try {
    const response = context.env.RISK_MARKET ? await context.env.RISK_MARKET.fetch(new Request(`https://risk-market.internal${incoming.pathname}${incoming.search}`, request)) : await fetch(request);
    const responseHeaders = new Headers({ "x-risk-market-request-id": requestId });
    for (const name of RESPONSE_HEADERS) {
      const value = response.headers.get(name);
      if (value) responseHeaders.set(name, value);
    }
    responseHeaders.set("x-content-type-options", "nosniff");
    responseHeaders.set("referrer-policy", "no-referrer");
    return new Response(response.body, { status: response.status, headers: responseHeaders });
  } catch (error) {
    const timeout = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
    console.error(JSON.stringify({ event: "risk_market_proxy_failed", requestId, path: incoming.pathname, code: timeout ? "MARKET_GATEWAY_TIMEOUT" : "MARKET_GATEWAY_UNREACHABLE" }));
    return json({ error: { code: timeout ? "MARKET_GATEWAY_TIMEOUT" : "MARKET_GATEWAY_UNREACHABLE", message: timeout ? "\u884C\u60C5\u7F51\u5173\u8BF7\u6C42\u8D85\u65F6" : "\u884C\u60C5\u7F51\u5173\u5F53\u524D\u4E0D\u53EF\u8FBE" }, requestId }, timeout ? 504 : 502);
  }
}

// lib/public-preview.ts
var previewHostname = /^(?:[a-z0-9-]+\.)?zxai-pr-preview\.pages\.dev$/;
var readerOrigin = "https://zxai-pr-public-reader.internal";
var marketParameters = /* @__PURE__ */ new Set(["ids", "include", "intervals", "quoteMode", "instruments", "interval", "limit", "instrument", "exchange"]);
function readError(status, message) {
  return Response.json({ error: message }, { status, headers: { "Cache-Control": "no-store" } });
}
function publicReadUrl(source, origin) {
  const market = publicMarketPath.test(source.pathname) && !/%(?:25|2e|2f|5c)/i.test(source.pathname);
  if (!market && source.pathname !== "/api/briefings/latest" && source.pathname !== "/api/public/status") return null;
  const target = new URL(origin);
  target.pathname = source.pathname;
  if (market) {
    for (const [name, value] of source.searchParams) {
      if (marketParameters.has(name)) target.searchParams.append(name, value);
    }
  }
  return target;
}
function publicReadRequest(url) {
  return new Request(url, { method: "GET", headers: { Accept: "application/json" }, redirect: "manual" });
}
function publicJsonResponse(response) {
  if (response.status >= 300 && response.status < 400 || !response.headers.get("content-type")?.toLowerCase().includes("application/json")) {
    return readError(502, "Public data source returned an unexpected response");
  }
  const headers = new Headers({ "Content-Type": "application/json", "X-Content-Type-Options": "nosniff" });
  headers.set("Cache-Control", response.headers.get("cache-control") ?? "no-store");
  return new Response(response.body, { status: response.status, headers });
}
async function readPublicPreview(request, env) {
  const url = new URL(request.url);
  if (!previewHostname.test(url.hostname)) return;
  if (request.method !== "GET") return new Response(null, { status: 405, headers: { Allow: "GET" } });
  const target = publicReadUrl(url, readerOrigin);
  if (!target) return readError(404, "Public route not found");
  if (!env.ZXAI_PUBLIC_READER) return readError(502, "Public reader binding unavailable");
  try {
    return publicJsonResponse(await env.ZXAI_PUBLIC_READER.fetch(publicReadRequest(target)));
  } catch {
    return readError(502, "Public data unavailable");
  }
}

export {
  proxyRiskMarket,
  readPublicPreview
};
