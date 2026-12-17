import { blogOrigin, isBlogPath } from "./urls.mjs";

const metadata = new Set(["/robots.txt", "/sitemap-0.xml", "/sitemap-index.xml"]);

function allowed(path) {
  return isBlogPath(path) || metadata.has(path) ||
    /^\/(?:_astro|assets)\//.test(path) || /^\/favicon\.(?:ico|svg)$/.test(path);
}

export default {
  async fetch(request, env) {
    if (!["GET", "HEAD"].includes(request.method)) {
      return new Response(null, { status: 405, headers: { Allow: "GET, HEAD" } });
    }
    const url = new URL(request.url);
    const path = url.pathname;
    if (!allowed(path) || /%(?:2f|5c|00)/i.test(path)) {
      return new Response("Not found", { status: 404 });
    }
    // Resolve against a fixed Pages deployment. Never relay client cookies,
    // authorization, request parameters or arbitrary upstream redirects.
    const target = new URL(env.PAGES_ORIGIN);
    target.pathname = metadata.has(path) ? "/blog-" + path.slice(1) : path;
    const result = await fetch(target, { method: request.method, redirect: "manual" });
    if (result.status >= 300 && result.status < 400) {
      const next = new URL(result.headers.get("location") || "", target);
      if (next.origin !== target.origin || !allowed(next.pathname) || next.pathname === path) {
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
