export const blogOrigin = "https://zxai.dev";
export const serviceOrigin = "https://zxai.trade";
const sections = ["/notes", "/projects"];
const exact = ["/", "/index.html", "/about", "/about/", "/about/index.html", ...sections];

export function isBlogPath(path) {
  return exact.includes(path) || sections.some(prefix => path.startsWith(prefix + "/"));
}

export const blogRoutes = [...exact, ...sections.map(prefix => prefix + "/*")];
