import {
  readPublicPreview
} from "../../../lib/chunk-6MDP2EIZ.js";

// functions/api/public/status.js
var endpoint = "https://runtime-api.zx-dx.xyz/api/v1/public/status";
var states = /* @__PURE__ */ new Set(["operational", "degraded", "offline", "unknown"]);
var state = (value) => states.has(value) ? value : "unknown";
var count = (value) => Number.isSafeInteger(value) && value >= 0 ? value : null;
function safeTimestamp(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T/.test(value)) return null;
  const millis = Date.parse(value);
  return Number.isFinite(millis) ? new Date(millis).toISOString() : null;
}
function selectPublicMetrics(source) {
  if (source?.schemaVersion !== "1" || typeof source.overall?.stale !== "boolean" || !Array.isArray(source.modules)) {
    throw new Error("Invalid status response");
  }
  const runtime = source.modules.find((module) => module?.id === "runtime");
  const memory = source.modules.find((module) => module?.id === "memory");
  return {
    stale: source.overall.stale,
    status: source.overall.stale ? "unknown" : state(source.overall.status),
    generatedAt: safeTimestamp(source.generatedAt),
    runtime: {
      status: state(runtime?.status),
      observedAt: safeTimestamp(runtime?.updatedAt),
      operational: count(runtime?.data?.operational),
      total: count(runtime?.data?.total)
    },
    memory: {
      status: state(memory?.status),
      observedAt: safeTimestamp(memory?.updatedAt),
      active: count(memory?.data?.activeCount),
      proposed: count(memory?.data?.proposedCount)
    }
  };
}
async function onRequest({ request, env }) {
  const preview = await readPublicPreview(request, env);
  if (preview) return preview;
  if (request.method !== "GET") return new Response(null, { status: 405, headers: { Allow: "GET" } });
  try {
    const upstream = await env.RUNTIME_PUBLIC_SERVICE.fetch(new Request(endpoint, {
      headers: { Accept: "application/json" },
      redirect: "manual"
    }));
    if (!upstream.ok) throw new Error();
    return Response.json(selectPublicMetrics(await upstream.json()), {
      headers: { "Cache-Control": "public, max-age=15, s-maxage=30", "X-Content-Type-Options": "nosniff" }
    });
  } catch {
    return Response.json({ error: "Public status unavailable" }, { status: 502, headers: { "Cache-Control": "no-store" } });
  }
}
export {
  onRequest
};
