import { publicMarketPath } from "../../../functions/_lib/market/proxy";

const previewHostname = /^(?:[a-z0-9-]+\.)?zxai-pr-preview\.pages\.dev$/;
const publicSite = "https://zxai.trade";

function error(status: number, message: string) {
  return Response.json({ error: message }, { status, headers: { "Cache-Control": "no-store" } });
}

/** The separate PR project deliberately has no production bindings. */
export async function readPublicPreview(request: Request, fetcher: typeof fetch = fetch) {
  const url = new URL(request.url);
  if (!previewHostname.test(url.hostname)) return;
  if (request.method !== "GET") return new Response(null, { status: 405, headers: { Allow: "GET" } });

  const isMarket = publicMarketPath.test(url.pathname) && !/%(?:25|2e|2f|5c)/i.test(url.pathname);
  if (!isMarket && url.pathname !== "/api/briefings/latest" && url.pathname !== "/api/public/status") {
    return error(404, "Public route not found");
  }

  const target = new URL(publicSite);
  target.pathname = url.pathname;
  if (isMarket) target.search = url.search;

  try {
    const response = await fetcher(target, {
      method: "GET",
      headers: { Accept: "application/json" },
      redirect: "manual",
    });
    if ((response.status >= 300 && response.status < 400) ||
        !response.headers.get("content-type")?.toLowerCase().includes("application/json")) {
      return error(502, "Public data source returned an unexpected response");
    }
    const headers = new Headers({ "Content-Type": "application/json", "X-Content-Type-Options": "nosniff" });
    headers.set("Cache-Control", response.headers.get("cache-control") ?? "no-store");
    return new Response(response.body, { status: response.status, headers });
  } catch {
    return error(502, "Public data unavailable");
  }
}
