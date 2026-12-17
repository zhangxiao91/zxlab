import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { blogOrigin } from "../sites/zxai-trade/blog/urls.mjs";
import { prepareEdition } from "./obsidian-publisher.ts";

const exec = promisify(execFile);
const root = fileURLToPath(new URL("../", import.meta.url));
const branch = "site/zxai-trade";
const upstream = "https://github.com/zhangxiao91/zxlab.git";
const wrangler = path.join(root, "node_modules/.bin/wrangler");
const previewOnly = process.argv.includes("--preview-only");
const source = process.argv.slice(2).find(arg => !arg.startsWith("--"));
if (!source) throw new Error("请选择 Markdown 笔记。");
const file = path.resolve(source);
const session = randomUUID();
const sandbox = await mkdtemp(path.join(tmpdir(), "zxlab-note-"));
const work = path.join(sandbox, "site");
const output = path.join(work, ".output/zxai-trade");
const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Shanghai" }).format(new Date());
type Edition = Awaited<ReturnType<typeof prepareEdition>>;
let current: Edition | undefined;
let lastActivity = Date.now();
let busy = false;
let published = false;
let origin = "";
let message = "正在读取所选笔记…";
let pendingCommit: string | undefined;

async function run(cwd: string, command: string, args: string[]) {
  const result = await exec(command, args, { cwd, maxBuffer: 8 * 1024 * 1024, timeout: 180_000 });
  return result.stdout.trim();
}
const git = (...args: string[]) => run(work, "git", args);

async function build(edition: Edition) {
  // Discard the previous preview as a whole, including images from earlier edits.
  await rm(work, { recursive: true, force: true });
  await run(root, "git", ["clone", "--quiet", "--local", "--no-recurse-submodules", root, work]);
  await symlink(path.join(root, "node_modules"), path.join(work, "node_modules"), "dir");
  await cp(path.join(root, "public/lab/yuzi/game"), path.join(work, "public/lab/yuzi/game"), { recursive: true });
  await writeFile(path.join(work, "src/content/notes", edition.slug + ".md"), edition.markdown);
  const assets = path.join(work, "public/assets/notes", edition.slug);
  if (edition.updating) await rm(assets, { recursive: true, force: true });
  if (edition.assets.length) await mkdir(assets, { recursive: true });
  for (const asset of edition.assets) await writeFile(path.join(work, asset.repoPath), asset.bytes);
  await run(work, process.execPath, ["node_modules/astro/bin/astro.mjs", "build", "--config", "scripts/zxai-trade.astro.config.mjs"]);
  await run(work, process.execPath, ["scripts/build-zxai-trade.mjs"]);
  await readFile(path.join(output, "site/notes", edition.slug, "index.html"));
}

function safeError(error: unknown) {
  if (error instanceof Error && !("cmd" in error)) return error.message;
  return message + "失败。请检查本地依赖、网络或登录状态后再试。";
}

async function refresh() {
  if (busy || published || pendingCommit) return;
  busy = true;
  try {
    const next = await prepareEdition(root, file, today);
    if (next.version === current?.version) return;
    current = undefined;
    message = "正在本机渲染…";
    await build(next);
    current = next;
    message = (next.updating ? "更新现有文章" : "新文章") + " · " + next.assets.length + " 张图片";
  } catch (error) {
    current = undefined;
    message = safeError(error);
  } finally {
    busy = false;
  }
}

async function productionVersion() {
  const json = await run(output, wrangler, ["pages", "deployment", "list", "--project-name", "zxai-trade", "--environment", "production", "--json"]);
  const source = JSON.parse(json)[0]?.Source;
  if (!/^[0-9a-f]{7,40}$/.test(source)) throw new Error("暂时无法核对线上版本。");
  return source as string;
}

async function verifyPage(url: string, edition: Edition) {
  const html = await readFile(path.join(output, "site/notes", edition.slug, "index.html"), "utf8");
  for (let attempt = 0; attempt < 6; attempt++) {
    const response = await fetch(url, { signal: AbortSignal.timeout(12_000) });
    if (response.ok && await response.text() === html) return;
    await new Promise(resolve => setTimeout(resolve, 2500));
  }
  throw new Error("页面还未同步到选定版本。请稍后重试。");
}

async function publish(version: string) {
  if (!current || version !== current.version || previewOnly) throw new Error("预览已过期。请核对最新内容。");
  const edition = current;
  const route = "/notes/" + encodeURIComponent(edition.slug) + "/";
  message = "核对线上版本";
  const original = await productionVersion();
  await git("merge-base", "--is-ancestor", original, "HEAD");
  const latest = await prepareEdition(root, file, today);
  if (version !== latest.version) throw new Error("笔记或附件已修改，请重新打开预览。");
  if (!pendingCommit) {
    const paths = ["src/content/notes/" + edition.slug + ".md"];
    const assetDir = "public/assets/notes/" + edition.slug;
    if (edition.assets.length || await git("ls-files", "--", assetDir)) paths.push(assetDir);
    message = "保存选定版本";
    await git("add", "--", ...paths);
    if (await git("diff", "--cached", "--name-only")) {
      await git("commit", "-m", "content(notes): publish " + edition.slug);
    }
    pendingCommit = await git("rev-parse", "HEAD");
  }
  const deploy = (target: string) => run(output, wrangler, [
    "pages", "deploy", "site", "--project-name", "zxai-trade", "--branch", target,
    "--commit-hash", pendingCommit!, "--commit-dirty=false",
  ]);
  message = "同步 GitHub";
  await git("push", upstream, "HEAD:refs/heads/" + branch);
  message = "检查线上预览";
  const preview = await deploy("selected-note");
  const address = preview.match(/https:\/\/[0-9a-f]+\.zxai-trade\.pages\.dev/)?.[0];
  if (!address) throw new Error("无法确定预览地址。");
  await verifyPage(address + route, edition);
  if (await productionVersion() !== original || !(await git("ls-remote", upstream, "refs/heads/" + branch)).startsWith(pendingCommit)) {
    throw new Error("站点在预览期间有更新，请重新打开发布工具。");
  }
  message = "发布正式站";
  await deploy("main");
  await verifyPage(blogOrigin + route, edition);
  published = true;
  message = "已发布并核对正式页面";
}

const mime: Record<string, string> = {
  ".css": "text/css", ".woff2": "font/woff2", ".webp": "image/webp", ".png": "image/png",
  ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".html": "text/html; charset=utf-8",
};
const server = createServer(async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if ("http://" + req.headers.host !== origin) return res.writeHead(403).end();
  try {
    const url = new URL(req.url!, origin);
    const route = decodeURIComponent(url.pathname);
    if (route.startsWith("/" + session + "/")) lastActivity = Date.now();
    if (req.method === "POST") {
      if (req.headers.origin !== origin || route !== "/" + session + "/publish" || previewOnly) return res.writeHead(403).end();
      if (busy || published) return res.writeHead(409).end();
      busy = true;
      try {
        await publish(url.searchParams.get("version") || "");
        res.end("ok");
      } catch (error) {
        message = safeError(error);
        res.writeHead(409).end(message);
      } finally {
        busy = false;
      }
      return;
    }
    if (req.method !== "GET") return res.writeHead(405).end();
    if (route === "/" + session + "/") {
      res.setHeader("Set-Cookie", "zxnote_" + session + "=1; HttpOnly; SameSite=Strict; Path=/");
      res.setHeader("Content-Security-Policy", "default-src 'self'; frame-ancestors 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'");
      res.setHeader("Content-Type", mime[".html"]);
      res.end((await readFile(path.join(root, "scripts/notes-desk.html"), "utf8"))
        .replaceAll("__BLOG_HOST__", new URL(blogOrigin).host));
    } else if (route === "/" + session + "/state") {
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ message, busy, published, previewOnly, version: current?.version, slug: current?.slug, title: current?.title }));
    } else {
      const article = route === "/" + session + "/article" && current && current.version === url.searchParams.get("version");
      const site = path.join(output, "site");
      const asset = path.resolve(site, "." + route);
      const ownSession = req.headers.cookie?.split("; ").includes("zxnote_" + session + "=1");
      const isAsset = ownSession && ["_astro", "assets"].some(folder => asset.startsWith(path.join(site, folder) + path.sep));
      if (!article && (!isAsset || !mime[path.extname(asset)] || asset.endsWith(".html"))) return res.writeHead(404).end();
      const filename = article ? path.join(site, "notes", current!.slug, "index.html") : asset;
      res.setHeader("Content-Type", mime[path.extname(filename)]);
      res.setHeader("Content-Security-Policy", "default-src 'none'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; frame-ancestors 'self'; base-uri 'none'");
      res.end(await readFile(filename));
    }
  } catch {
    res.writeHead(404).end();
  }
});

async function close() {
  clearInterval(timer);
  server.close();
  await rm(sandbox, { recursive: true, force: true });
}
const timer = setInterval(() => {
  if (Date.now() - lastActivity > 5 * 60_000 && !busy) void close();
  else if (Date.now() - lastActivity < 5000) void refresh();
}, 2000);
process.once("SIGINT", close);
process.once("SIGTERM", close);
server.listen(0, "127.0.0.1", async () => {
  const address = server.address();
  if (!address || typeof address === "string") return;
  origin = "http://127.0.0.1:" + address.port;
  const url = origin + "/" + session + "/";
  console.log(url);
  if (!process.argv.includes("--no-open")) await exec("open", [url]);
  await refresh();
});
