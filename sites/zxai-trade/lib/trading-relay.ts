import { marketAgentPathAllowed } from "../../../functions/_lib/private-proxy";
import { RiskReviewError, verifyCloudflareAccess, type RiskReviewEnv } from "../../../functions/_lib/risk/review";
import { blogOrigin, legacyOrigin } from "../blog/urls.mjs";

const upstream = "https://beta.zxlab.pages.dev";
const marketAgentPrefix = "/api/private/market-agent/";
const postPaths = { review: "/api/risk/review", "parse-draft": "/api/holdings/parse-draft" } as const;
const privateHeaders = {
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow",
};

export interface TradeContext {
  request: Request;
  env: RiskReviewEnv;
}

type Endpoint = "market-agent" | keyof typeof postPaths;
interface Dependencies {
  verifyAccess?: typeof verifyCloudflareAccess;
  fetcher?: typeof fetch;
}

function fail(status: number, code: string, message: string) {
  return Response.json({ error: { code, message } }, { status, headers: privateHeaders });
}

function validateRoute(url: URL, method: string, endpoint: Endpoint) {
  if (url.origin !== blogOrigin && url.origin !== legacyOrigin) return fail(404, "NOT_FOUND", "页面不存在。");
  if (endpoint === "market-agent") {
    if (!url.pathname.startsWith(marketAgentPrefix)) return fail(404, "NOT_FOUND", "页面不存在。");
    const suffix = url.pathname.slice(marketAgentPrefix.length - 1);
    if (/%(?:2f|5c|2e|25)/i.test(suffix) || !marketAgentPathAllowed(suffix, method)) {
      return fail(404, "PRIVATE_ROUTE_NOT_ALLOWED", "请求路径或方法不受支持。");
    }
  } else {
    if (url.pathname !== postPaths[endpoint]) return fail(404, "NOT_FOUND", "页面不存在。");
    if (method !== "POST") return fail(405, "METHOD_NOT_ALLOWED", "此接口仅支持 POST。");
  }
}

export async function forwardTradeRequest(context: TradeContext, endpoint: Endpoint, dependencies: Dependencies = {}) {
  const { request, env } = context;
  const url = new URL(request.url);
  const method = request.method.toUpperCase();
  const rejected = validateRoute(url, method, endpoint);
  if (rejected) return rejected;

  const origin = request.headers.get("Origin");
  const siteHint = request.headers.get("Sec-Fetch-Site");
  if ((origin && origin !== url.origin) || (siteHint && !["same-origin", "none"].includes(siteHint)) || (method !== "GET" && origin !== url.origin)) {
    return fail(403, "ORIGIN_REQUIRED", "请从交易工作台执行此操作。");
  }

  const assertion = request.headers.get("cf-access-jwt-assertion");
  if (!assertion) return fail(401, "ACCESS_REQUIRED", "请使用 Cloudflare Access 登录。");
  try {
    const claims = await (dependencies.verifyAccess ?? verifyCloudflareAccess)(request, env);
    if (typeof claims.sub !== "string" || !claims.sub || typeof claims.email !== "string" || !claims.email ||
      claims.common_name || request.headers.has("cf-access-client-id") || request.headers.has("cf-access-client-secret")) {
      return fail(403, "HUMAN_REQUIRED", "此入口仅供已登录的个人使用。");
    }
  } catch (error) {
    return fail(error instanceof RiskReviewError ? error.status : 503, "ACCESS_REQUIRED", "请重新验证登录状态。");
  }

  // Both hostnames share the Access application. The upstream verifies the user's
  // session again and applies its own account and operation permissions.
  const target = new URL(upstream);
  target.pathname = url.pathname;
  target.search = url.search;
  const headers = new Headers({
    Cookie: "CF_Authorization=" + assertion,
    Accept: request.headers.get("Accept") ?? "application/json",
  });
  const contentType = request.headers.get("Content-Type");
  if (contentType) headers.set("Content-Type", contentType);
  let response: Response;
  try {
    response = await (dependencies.fetcher ?? fetch)(target, {
      method, headers, body: method === "GET" ? undefined : request.body,
      redirect: "manual", signal: request.signal,
    });
  } catch {
    return fail(502, "PRIVATE_UPSTREAM_UNAVAILABLE", "复盘服务暂时无法连接。");
  }
  if ((response.status >= 300 && response.status < 400) || /text\/html/i.test(response.headers.get("Content-Type") ?? "")) {
    return fail(401, "ACCESS_REQUIRED", "上游登录状态未确认，请重新授权。");
  }
  const outputHeaders = new Headers(privateHeaders);
  for (const name of ["content-type", "x-zx-trace-id"]) {
    const value = response.headers.get(name);
    if (value) outputHeaders.set(name, value);
  }
  return new Response(response.body, { status: response.status, headers: outputHeaders });
}
