import {
  RiskReviewError,
  verifyCloudflareAccess
} from "../../../lib/chunk-DZCC3BJX.js";

// ../../functions/api/private/session.ts
var headers = {
  "Content-Type": "text/html; charset=utf-8",
  "Cache-Control": "private, no-store",
  "Content-Security-Policy": "default-src 'none'; connect-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow"
};
function safeReturnTo(request) {
  const url = new URL(request.url);
  const raw = url.searchParams.get("returnTo") ?? "/";
  if (!raw.startsWith("/") || raw.startsWith("//")) return "/";
  const destination = new URL(raw, url.origin);
  return destination.origin === url.origin ? `${destination.pathname}${destination.search}${destination.hash}` : "/";
}
function escapeHtml(value) {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[character]);
}
function scriptValue(value) {
  return JSON.stringify(value).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
}
function sessionTarget(request) {
  return new URL(request.url).searchParams.get("service") === "market-agent" ? { label: "Market Agent", probe: "/api/private/market-agent/profile" } : { label: "Signal", probe: "/api/signal/api/watches" };
}
function document(returnTo, verified, target) {
  const title = verified ? "\u7EDF\u4E00\u6388\u6743\u5DF2\u5B8C\u6210" : "\u7EDF\u4E00\u6388\u6743\u6682\u65F6\u65E0\u6CD5\u786E\u8BA4";
  const copy = verified ? `\u6B63\u5728\u786E\u8BA4 ${target.label} \u79C1\u6709\u4F1A\u8BDD\u3002` : "\u8BF7\u8FD4\u56DE\u539F\u9875\u9762\u540E\u91CD\u65B0\u6253\u5F00\u6388\u6743\u7A97\u53E3\u3002";
  const script = verified ? `<script>
    const message = { type: "zxlab:private-access-ready" };
    const confirmPrivateSession = async () => {
      const status = document.querySelector("[data-private-access-status]");
      try {
        const response = await fetch(${scriptValue(target.probe)}, {
          credentials: "include",
          redirect: "manual",
        });
        if (response.status !== 200 || response.type === "opaqueredirect") {
          throw new Error("Private session is not ready");
        }
        if (typeof BroadcastChannel === "function") {
          const channel = new BroadcastChannel("zxlab-private-access");
          channel.postMessage(message);
          channel.close();
        }
        if (window.opener && !window.opener.closed) {
          try { window.opener.postMessage(message, window.location.origin); } catch {}
        }
        window.close();
        window.setTimeout(() => window.location.replace(${scriptValue(returnTo)}), 350);
      } catch {
        if (status) {
          status.dataset.state = "waiting";
          status.textContent = "Access \u767B\u5F55\u5DF2\u5B8C\u6210\uFF0C\u4F46 ${target.label} \u79C1\u6709\u4F1A\u8BDD\u5C1A\u672A\u53EF\u7528\u3002\u8BF7\u4FDD\u7559\u6B64\u7A97\u53E3\u5E76\u91CD\u65B0\u8F7D\u5165\u3002";
        }
      }
    };
    void confirmPrivateSession();
  <\/script>` : "";
  return `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${title} | zxlab</title>
    <style>
      :root { color-scheme: light; font-family: Geist, system-ui, sans-serif; background: #f4f2ea; color: #1d1f19; }
      body { min-height: 100vh; margin: 0; display: grid; place-items: center; }
      main { width: min(34rem, calc(100vw - 3rem)); }
      p { margin: 0 0 1rem; color: #64665e; font-size: .95rem; line-height: 1.7; }
      h1 { max-width: 14ch; margin: 0 0 1.25rem; font-size: clamp(2.25rem, 8vw, 4.5rem); line-height: .98; letter-spacing: 0; }
      a { display: inline-flex; align-items: center; min-height: 2.75rem; padding: 0 1rem; background: #1d1f19; color: #f4f2ea; text-decoration: none; }
    </style>
  </head>
  <body>
    <main>
      <p>ZXLab Private Access</p>
      <h1>${title}</h1>
      <p data-private-access-status>${copy}</p>
      <a href="${escapeHtml(returnTo)}">\u8FD4\u56DE ZXLab</a>
    </main>
    ${script}
  </body>
</html>`;
}
async function completePrivateAccess(context, dependencies = {}) {
  const returnTo = safeReturnTo(context.request);
  const target = sessionTarget(context.request);
  try {
    await (dependencies.verifyAccess ?? verifyCloudflareAccess)(context.request, context.env);
    return new Response(document(returnTo, true, target), { status: 200, headers });
  } catch (cause) {
    const error = cause instanceof RiskReviewError ? cause : new RiskReviewError("ACCESS_UNAVAILABLE", "Cloudflare Access \u6682\u65F6\u65E0\u6CD5\u6821\u9A8C\u3002", 503, { cause });
    return new Response(document(returnTo, false, target), { status: error.status, headers });
  }
}
var onRequestGet = (context) => completePrivateAccess(context);
export {
  onRequestGet
};
