import {
  readPublicPreview
} from "../../../lib/chunk-6MDP2EIZ.js";

// functions/api/briefings/latest.js
var endpoint = "https://signal-api.zx-dx.xyz/api/briefings/latest";
function unavailable(reason) {
  return Response.json({ error: "\u516C\u5F00\u65E5\u62A5\u6682\u65F6\u65E0\u6CD5\u8BFB\u53D6", reason }, {
    status: 502,
    headers: { "Cache-Control": "no-store" }
  });
}
async function onRequest({ request, env }) {
  const preview = await readPublicPreview(request, env);
  if (preview) return preview;
  if (request.method !== "GET") {
    return new Response(null, { status: 405, headers: { Allow: "GET" } });
  }
  if (!env.SIGNAL_PUBLIC_SERVICE) return unavailable("binding-missing");
  let upstream;
  try {
    upstream = await env.SIGNAL_PUBLIC_SERVICE.fetch(new Request(endpoint, {
      headers: { Accept: "application/json" },
      redirect: "manual"
    }));
  } catch {
    return unavailable("source-unreachable");
  }
  if (!upstream.ok) return unavailable("source-http-" + upstream.status);
  let issue;
  try {
    issue = await upstream.json();
  } catch {
    return unavailable("source-format");
  }
  if (!issue || issue.dataOrigin !== "real" || !Array.isArray(issue.items) || typeof issue.date !== "string") {
    return unavailable("no-public-issue");
  }
  return Response.json(issue, { headers: { "Cache-Control": "public, max-age=30, s-maxage=60", "X-Content-Type-Options": "nosniff" } });
}
export {
  onRequest
};
