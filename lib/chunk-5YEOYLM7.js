import {
  RiskReviewError,
  verifyCloudflareAccess
} from "./chunk-DZCC3BJX.js";

// ../../packages/market-agent-schema/src/index.ts
var PORTFOLIO_SNAPSHOT_MAX_TTL_MS = 36 * 60 * 60 * 1e3;
var PORTFOLIO_SNAPSHOT_MAX_AGE_MS = 36 * 60 * 60 * 1e3;

// ../../functions/_lib/private-proxy.ts
var marketAgentPathAllowed = (path, method) => {
  if (path === "/ask") return method === "POST";
  if (path === "/runs" || path === "/watchlist" || path === "/portfolio-snapshot") return method === "GET" || method === "POST";
  if (["/today", "/profile", "/quality", "/export", "/alert-rule-drafts"].includes(path)) return method === "GET";
  if (["/portfolio-snapshot/stop", "/portfolio-snapshot/purge"].includes(path)) return method === "POST";
  if (/^\/dossiers\/[^/]+$/.test(path)) return method === "GET" || method === "DELETE";
  if (/^\/dossiers\/[^/]+\/thesis-proposals$/.test(path)) return method === "POST";
  if (/^\/dossier-proposals\/[^/]+\/(?:confirm|dismiss|alert-rule-drafts)$/.test(path)) return method === "POST";
  if (/^\/runs\/[^/]+\/dossier-projection$/.test(path)) return method === "GET";
  if (/^\/runs\/[^/]+\/dossier-projection\/rebase$/.test(path)) return method === "POST";
  if (/^\/runs\/[^/]+$/.test(path)) return method === "GET" || method === "DELETE";
  if (/^\/runs\/[^/]+\/(?:feedback|rerun|retry|cancel)$/.test(path)) return method === "POST";
  return /^\/runs\/[^/]+\/(?:evidence|stream|trace|tool-trace)$/.test(path) && method === "GET";
};

// lib/trading-relay.ts
var site = "https://zxai.trade";
var upstream = "https://beta.zxlab.pages.dev";
var marketAgentPrefix = "/api/private/market-agent/";
var postPaths = { review: "/api/risk/review", "parse-draft": "/api/holdings/parse-draft" };
var privateHeaders = {
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow"
};
function fail(status, code, message) {
  return Response.json({ error: { code, message } }, { status, headers: privateHeaders });
}
function validateRoute(url, method, endpoint) {
  if (url.origin !== site) return fail(404, "NOT_FOUND", "\u9875\u9762\u4E0D\u5B58\u5728\u3002");
  if (endpoint === "market-agent") {
    if (!url.pathname.startsWith(marketAgentPrefix)) return fail(404, "NOT_FOUND", "\u9875\u9762\u4E0D\u5B58\u5728\u3002");
    const suffix = url.pathname.slice(marketAgentPrefix.length - 1);
    if (/%(?:2f|5c|2e|25)/i.test(suffix) || !marketAgentPathAllowed(suffix, method)) {
      return fail(404, "PRIVATE_ROUTE_NOT_ALLOWED", "\u8BF7\u6C42\u8DEF\u5F84\u6216\u65B9\u6CD5\u4E0D\u53D7\u652F\u6301\u3002");
    }
  } else {
    if (url.pathname !== postPaths[endpoint]) return fail(404, "NOT_FOUND", "\u9875\u9762\u4E0D\u5B58\u5728\u3002");
    if (method !== "POST") return fail(405, "METHOD_NOT_ALLOWED", "\u6B64\u63A5\u53E3\u4EC5\u652F\u6301 POST\u3002");
  }
}
async function forwardTradeRequest(context, endpoint, dependencies = {}) {
  const { request, env } = context;
  const url = new URL(request.url);
  const method = request.method.toUpperCase();
  const rejected = validateRoute(url, method, endpoint);
  if (rejected) return rejected;
  const origin = request.headers.get("Origin");
  const siteHint = request.headers.get("Sec-Fetch-Site");
  if (origin && origin !== site || siteHint && !["same-origin", "none"].includes(siteHint) || method !== "GET" && origin !== site) {
    return fail(403, "ORIGIN_REQUIRED", "\u8BF7\u4ECE\u4EA4\u6613\u5DE5\u4F5C\u53F0\u6267\u884C\u6B64\u64CD\u4F5C\u3002");
  }
  const assertion = request.headers.get("cf-access-jwt-assertion");
  if (!assertion) return fail(401, "ACCESS_REQUIRED", "\u8BF7\u4F7F\u7528 Cloudflare Access \u767B\u5F55\u3002");
  try {
    const claims = await (dependencies.verifyAccess ?? verifyCloudflareAccess)(request, env);
    if (typeof claims.sub !== "string" || !claims.sub || typeof claims.email !== "string" || !claims.email || claims.common_name || request.headers.has("cf-access-client-id") || request.headers.has("cf-access-client-secret")) {
      return fail(403, "HUMAN_REQUIRED", "\u6B64\u5165\u53E3\u4EC5\u4F9B\u5DF2\u767B\u5F55\u7684\u4E2A\u4EBA\u4F7F\u7528\u3002");
    }
  } catch (error) {
    return fail(error instanceof RiskReviewError ? error.status : 503, "ACCESS_REQUIRED", "\u8BF7\u91CD\u65B0\u9A8C\u8BC1\u767B\u5F55\u72B6\u6001\u3002");
  }
  const target = new URL(upstream);
  target.pathname = url.pathname;
  target.search = url.search;
  const headers = new Headers({
    Cookie: "CF_Authorization=" + assertion,
    Accept: request.headers.get("Accept") ?? "application/json"
  });
  const contentType = request.headers.get("Content-Type");
  if (contentType) headers.set("Content-Type", contentType);
  let response;
  try {
    response = await (dependencies.fetcher ?? fetch)(target, {
      method,
      headers,
      body: method === "GET" ? void 0 : request.body,
      redirect: "manual",
      signal: request.signal
    });
  } catch {
    return fail(502, "PRIVATE_UPSTREAM_UNAVAILABLE", "\u590D\u76D8\u670D\u52A1\u6682\u65F6\u65E0\u6CD5\u8FDE\u63A5\u3002");
  }
  if (response.status >= 300 && response.status < 400 || /text\/html/i.test(response.headers.get("Content-Type") ?? "")) {
    return fail(401, "ACCESS_REQUIRED", "\u4E0A\u6E38\u767B\u5F55\u72B6\u6001\u672A\u786E\u8BA4\uFF0C\u8BF7\u91CD\u65B0\u6388\u6743\u3002");
  }
  const outputHeaders = new Headers(privateHeaders);
  for (const name of ["content-type", "x-zx-trace-id"]) {
    const value = response.headers.get(name);
    if (value) outputHeaders.set(name, value);
  }
  return new Response(response.body, { status: response.status, headers: outputHeaders });
}

export {
  forwardTradeRequest
};
