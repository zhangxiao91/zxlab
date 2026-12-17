import { blogOrigin, serviceOrigin, isBlogPath } from "../sites/zxai-trade/blog/urls.mjs";
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const dist = join(root, "dist");
const source = join(root, "sites/zxai-trade");
const output = join(root, ".output/zxai-trade");
const origin = serviceOrigin;
const beta = "https://beta.zxlab.pages.dev";
const readers = ["briefing", "status"];
const aliases = ["/lab/yuzhi/", "/lab/yuzhi/game/"];
const game = "/lab/yuzi/game/";
const sitemapNamespace = "http://www.sitemaps.org/schemas/sitemap/0.9";

function collectionPages(collection) {
  const directory = join(dist, collection);
  return readdirSync(directory, { recursive: true, encoding: "utf8" })
    .map((name) => name.split(sep).join("/"))
    .filter((name) => name === "index.html" || name.endsWith("/index.html"))
    .map((name) => `/${collection}/${name.slice(0, -"index.html".length)}`);
}

const pages = [
  "/", "/about/", "/lab/", "/lab/boopi-cycling/", "/lab/yuzi/", "/lab/trading/",
  ...readers.map((name) => `/${name}/`),
  ...collectionPages("projects"), ...collectionPages("notes"),
].sort();
const routes = new Set([...pages, ...aliases, game]);

// Absolute links can deliberately open the private Signal edition on beta.
// Only local page links are relocated. Preserve search params and fragments.
function originFor(path) {
  return isBlogPath(path) ? blogOrigin : serviceOrigin;
}

function destination(href, current) {
  for (const base of [blogOrigin, serviceOrigin, "https://zx-dx.xyz"]) {
    if (href.startsWith(base + "/")) {
      href = href.slice(base.length);
      break;
    }
  }
  if (!href.startsWith("/") || href.startsWith("//")) return href;
  const url = new URL(href, origin);
  const path = decodeURIComponent(url.pathname).replace(/\/index\.html$/, "/");
  const route = path.endsWith("/") ? path : path + "/";
  if (routes.has(route)) {
    const target = originFor(route);
    return (target === current ? "" : target) + route + url.search + url.hash;
  }
  if (path.startsWith("/api/") && current === blogOrigin) return serviceOrigin + href;
  if (path.startsWith("/api/") || /\.[a-z\d]+$/i.test(path)) return href;
  return beta + href;
}

function pageHtml(html, route) {
  const current = originFor(route);
  return html
    .replace(/<a\b[^>]*>/gi, (tag) =>
      tag.replace(/\bhref=(["'])([^"']*)\1/i, (_, quote, href) =>
        `href=${quote}${destination(href, current)}${quote}`))
    .replace(/(<(?:link\b[^>]*\brel="canonical"[^>]*\bhref|meta\b[^>]*\bproperty="og:url"[^>]*\bcontent)=")https:\/\/[^/"]+(?=[/"])/g, "$1" + current);
}

function write(site, name, contents) {
  const file = join(site, name);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, contents);
}

// Astro emits absolute asset URLs in HTML and CSS; the module graph also uses
// relative chunk imports and root-relative Vite preload entries. Collect all
// of them, including delayed chart imports and URLs embedded in island props.
function collectAssets(text, from, pending) {
  const decoded = text.replaceAll("&quot;", '"').replaceAll("&#39;", "'");
  const paths = /(?:^|[\s"'(`=,])((?:\.{1,2}\/|\/(?!\/)|_astro\/|assets\/)[^\s\x00-\x1f"'`<>()[\]{},?#]+\.(?:css|m?js|woff2?|otf|ttf|wasm|svg|png|webp|avif|gif|jpe?g|ico|json|mp[34]|webm|pdf|zip))(?=[?#\s"'`<>),]|$)/gi;
  for (const [, value] of decoded.matchAll(paths)) {
    const path = /^(?:_astro|assets)\//.test(value) ? "/" + value : value;
    const url = new URL(path, origin + from);
    const owned = decodeURIComponent(url.pathname);
    if (url.origin === origin && (owned.startsWith("/_astro/") || owned.startsWith("/assets/"))) {
      pending.add(owned);
    }
  }
}

function copyAssets(site, pending) {
  // Set iteration includes new entries added by the imported modules.
  for (const asset of pending) {
    const sourceFile = join(dist, asset);
    if (!existsSync(sourceFile)) throw new Error(`Missing build asset: ${asset}`);
    const target = join(site, asset);
    mkdirSync(dirname(target), { recursive: true });
    cpSync(sourceFile, target);
    if (/\.(?:css|m?js)$/i.test(asset)) collectAssets(readFileSync(sourceFile, "utf8"), asset, pending);
  }
}

function xml(body) {
  return '<?xml version="1.0" encoding="UTF-8"?>\n' + body + "\n";
}

function xmlLocation(value) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

function buildSite(site) {
  const assets = new Set();
  for (const route of [...pages, ...aliases]) {
    const reader = readers.find((name) => route === `/${name}/`);
    const page = join(dist, reader ? `_trade/${reader}` : route, "index.html");
    const html = pageHtml(readFileSync(page, "utf8"), route);
    write(site, join(route, "index.html"), html);
    collectAssets(html, route, assets);
  }
  const notFound = pageHtml(readFileSync(join(dist, "404.html"), "utf8"), "/404.html");
  write(site, "404.html", notFound);
  collectAssets(notFound, "/404.html", assets);
  copyAssets(site, assets);
  for (const name of readers) {
    cpSync(join(source, "client", name + ".js"), join(site, name, "public.js"));
  }
  cpSync(join(dist, game), join(site, game), { recursive: true });
  for (const file of ["favicon.svg", "favicon.ico"]) cpSync(join(dist, file), join(site, file));
  for (const base of [blogOrigin, serviceOrigin]) {
    const prefix = base === blogOrigin ? "blog-" : "";
    const entries = pages.filter(route => originFor(route) === base)
      .map(route => `  <url><loc>${xmlLocation(new URL(route, base).href)}</loc></url>`).join("\n");
    write(site, prefix + "sitemap-0.xml", xml(`<urlset xmlns="${sitemapNamespace}">\n${entries}\n</urlset>`));
    write(site, prefix + "sitemap-index.xml", xml(`<sitemapindex xmlns="${sitemapNamespace}"><sitemap><loc>${base}/sitemap-0.xml</loc></sitemap></sitemapindex>`));
    write(site, prefix + "robots.txt", `User-agent: *\nAllow: /\n\nSitemap: ${base}/sitemap-index.xml\n`);
  }
}

mkdirSync(output, { recursive: true });
const temporary = mkdtempSync(join(output, "site-"));
try {
  buildSite(temporary);
  rmSync(join(output, "site"), { recursive: true, force: true });
  renameSync(temporary, join(output, "site"));
} finally {
  rmSync(temporary, { recursive: true, force: true });
}
execFileSync(process.execPath, [join(source, "build-functions.mjs")], { cwd: root, stdio: "inherit" });
console.log(`Prepared ${pages.length} public pages in ${relative(root, output)}`);
