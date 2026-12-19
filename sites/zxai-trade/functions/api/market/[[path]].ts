import { blogOrigin, legacyOrigin } from "../../../blog/urls.mjs";
import { proxyRiskMarket, type RiskMarketFunctionContext } from "../../../../../functions/_lib/market/proxy";
import { readPublicPreview, type PreviewReaderEnv } from "../../../lib/public-preview";

export async function onRequest(context: RiskMarketFunctionContext & { env: PreviewReaderEnv }) {
  const preview = await readPublicPreview(context.request, context.env);
  if (preview) return preview;
  if ([blogOrigin, legacyOrigin].includes(new URL(context.request.url).origin) && !context.env.RISK_MARKET) {
    return Response.json({ error: "Public market binding unavailable" }, { status: 502, headers: { "Cache-Control": "no-store" } });
  }
  return proxyRiskMarket(context);
}
