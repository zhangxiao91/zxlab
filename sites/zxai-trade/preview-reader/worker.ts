import { blogOrigin } from "../blog/urls.mjs";
import { onRequest as briefing } from "../functions/api/briefings/latest.js";
import { onRequest as status } from "../functions/api/public/status.js";
import { onRequest as market } from "../functions/api/market/[[path]]";
import { publicJsonResponse, publicReadRequest, publicReadUrl, readError, readerOrigin, type PublicService } from "../lib/public-preview";

interface ReaderEnv {
  SIGNAL_PUBLIC_SERVICE: PublicService;
  RUNTIME_PUBLIC_SERVICE: PublicService;
  RISK_MARKET: PublicService;
}

export default {
  async fetch(request: Request, env: ReaderEnv): Promise<Response> {
    const url = new URL(request.url);
    if (url.origin !== readerOrigin) return readError(404, "Public route not found");
    if (request.method !== "GET") return new Response(null, { status: 405, headers: { Allow: "GET" } });
    // Use the production handlers on a fixed internal Request, never the PR's
    // host, authorization, or cookies. No request is sent to this public URL.
    const target = publicReadUrl(url, blogOrigin);
    if (!target) return readError(404, "Public route not found");
    const cleanRequest = publicReadRequest(target);
    try {
      let response: Response;
      if (target.pathname === "/api/briefings/latest") {
        response = await briefing({ request: cleanRequest, env });
      } else if (target.pathname === "/api/public/status") {
        response = await status({ request: cleanRequest, env });
      } else {
        if (!env.RISK_MARKET) return readError(502, "Public market binding unavailable");
        const riskMarket = { fetch: (upstream: Request) => env.RISK_MARKET.fetch(new Request(upstream, { redirect: "manual" })) };
        response = await market({ request: cleanRequest, env: { RISK_MARKET: riskMarket } });
      }
      return publicJsonResponse(response);
    } catch {
      return readError(502, "Public data unavailable");
    }
  },
};
