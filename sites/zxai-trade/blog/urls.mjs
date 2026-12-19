export const blogOrigin = "https://zxai.dev";
export const legacyOrigin = "https://zxai.trade";

const sections = ["/notes", "/projects", "/lab", "/briefing", "/status", "/_astro", "/assets"];
const exact = ["/", "/index.html", "/about", "/about/", "/about/index.html",
  "/favicon.svg", "/favicon.ico", "/robots.txt", "/sitemap-0.xml", "/sitemap-index.xml", ...sections];

export function isSitePath(path) {
  return exact.includes(path) || sections.some(prefix => path.startsWith(prefix + "/"));
}

export function isPublicApi(path) {
  return path === "/api/briefings/latest" || path === "/api/public/status" || path.startsWith("/api/market/");
}

export const blogRoutes = [...exact, ...sections.map(prefix => prefix + "/*")];
