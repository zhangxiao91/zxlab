import { publicMarketPath } from "../../../functions/_lib/market/proxy";

const previewHostname = /^(?:[a-z0-9-]+\.)?zxai-pr-preview\.pages\.dev$/;
export const readerOrigin = "https://zxai-pr-public-reader.internal";
const marketParameters = new Set(["ids", "include", "intervals", "quoteMode", "instruments", "interval", "limit", "instrument", "exchange"]);

export interface PublicService {
  fetch(request: Request): Promise<Response>;
}

export interface PreviewReaderEnv {
  ZXAI_PUBLIC_READER?: PublicService;
}

export function readError(status: number, message: string) {
  return Response.json({ error: message }, { status, headers: { "Cache-Control": "no-store" } });
}

export function publicReadUrl(source: URL, origin: string): URL | null {
  const market = publicMarketPath.test(source.pathname) && !/%(?:25|2e|2f|5c)/i.test(source.pathname);
  if (!market && source.pathname !== "/api/briefings/latest" && source.pathname !== "/api/public/status") return null;
  const target = new URL(origin);
  target.pathname = source.pathname;
  if (market) {
    for (const [name, value] of source.searchParams) {
      if (marketParameters.has(name)) target.searchParams.append(name, value);
    }
  }
  return target;
}

export function publicReadRequest(url: URL) {
  return new Request(url, { method: "GET", headers: { Accept: "application/json" }, redirect: "manual" });
}

export function publicJsonResponse(response: Response) {
  if ((response.status >= 300 && response.status < 400) || !response.headers.get("content-type")?.toLowerCase().includes("application/json")) {
    return readError(502, "Public data source returned an unexpected response");
  }
  const headers = new Headers({ "Content-Type": "application/json", "X-Content-Type-Options": "nosniff" });
  headers.set("Cache-Control", response.headers.get("cache-control") ?? "no-store");
  return new Response(response.body, { status: response.status, headers });
}

export async function readPublicPreview(request: Request, env: PreviewReaderEnv) {
  const url = new URL(request.url);
  if (!previewHostname.test(url.hostname)) return;
  if (request.method !== "GET") return new Response(null, { status: 405, headers: { Allow: "GET" } });
  const target = publicReadUrl(url, readerOrigin);
  if (!target) return readError(404, "Public route not found");
  if (!env.ZXAI_PUBLIC_READER) return readError(502, "Public reader binding unavailable");
  try {
    return publicJsonResponse(await env.ZXAI_PUBLIC_READER.fetch(publicReadRequest(target)));
  } catch {
    return readError(502, "Public data unavailable");
  }
}
