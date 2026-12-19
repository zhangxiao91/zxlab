import { blogOrigin, isSitePath, isPublicApi } from "./urls.mjs";
import { publicReadUrl, publicReadRequest, publicJsonResponse } from "../lib/public-preview.ts";
import { forwardTradeRequest } from "../lib/trading-relay.ts";
import { onRequestGet as session } from "../functions/api/private/session.ts";

function privateApi(request, env, url) {
  if (url.origin !== blogOrigin) return new Response(null, { status: 404 });
  const context = { request, env };
  if (url.pathname === "/api/private/session" && request.method === "GET") return session(context);
  if (url.pathname.startsWith("/api/private/market-agent/")) return forwardTradeRequest(context, "market-agent");
  if (url.pathname === "/api/holdings/parse-draft") return forwardTradeRequest(context, "parse-draft");
  if (url.pathname === "/api/risk/review") return forwardTradeRequest(context, "review");
  return new Response(null, { status: 404 });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    if (/%(?:2f|5c|00)/i.test(path)) return new Response(null, { status: 404 });
    if (path.startsWith("/api/")) {
      if (!isPublicApi(path)) return privateApi(request, env, url);
      if (request.method !== "GET") return new Response(null, { status: 405, headers: { Allow: "GET" } });
      const target = publicReadUrl(url, env.PAGES_ORIGIN);
      if (!target) return new Response(null, { status: 404 });
      return publicJsonResponse(await fetch(publicReadRequest(target)));
    }
    if (!["GET", "HEAD"].includes(request.method)) {
      return new Response(null, { status: 405, headers: { Allow: "GET, HEAD" } });
    }
    if (!isSitePath(path)) return new Response("Not found", { status: 404 });
    const target = new URL(env.PAGES_ORIGIN);
    target.pathname = path;
    const result = await fetch(target, { method: request.method, redirect: "manual" });
    if (result.status >= 300 && result.status < 400) {
      const next = new URL(result.headers.get("location") || "", target);
      if (next.origin !== target.origin || !isSitePath(next.pathname) || next.pathname === path) {
        return new Response("Not found", { status: 404 });
      }
      url.pathname = next.pathname;
      return Response.redirect(url.href, result.status);
    }
    const response = new Response(result.body, result);
    response.headers.delete("set-cookie");
    if (url.origin !== blogOrigin) response.headers.set("X-Robots-Tag", "noindex");
    return response;
  },
};
