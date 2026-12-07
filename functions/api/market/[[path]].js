import {
  proxyRiskMarket,
  readPublicPreview
} from "../../../lib/chunk-6MDP2EIZ.js";

// functions/api/market/[[path]].ts
async function onRequest(context) {
  const preview = await readPublicPreview(context.request, context.env);
  if (preview) return preview;
  if (new URL(context.request.url).hostname === "zxai.trade" && !context.env.RISK_MARKET) {
    return Response.json({ error: "Public market binding unavailable" }, { status: 502, headers: { "Cache-Control": "no-store" } });
  }
  return proxyRiskMarket(context);
}
export {
  onRequest
};
