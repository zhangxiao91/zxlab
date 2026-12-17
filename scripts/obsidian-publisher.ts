import { blogOrigin } from "../sites/zxai-trade/blog/urls.mjs";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import {
  mkdir,
  realpath,
  readFile,
  readdir,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkStringify from "remark-stringify";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import {
  coverCachePaths,
  coverSourceHash,
  readCoverPreview,
  type CoverInput,
} from "./note-cover-pipeline.ts";

export type NoteCategory = "technical" | "journal";

export interface ManifestEntry {
  source: string;
  category: NoteCategory;
  slug: string;
  title: string;
  aliases: string[];
  publishedAt: string;
  updatedAt: string;
  output: string;
  assets: string[];
  digest: string;
  cover?: GeneratedCover;
}

export interface GeneratedCover {
  repoPath: string;
  publicPath: string;
  alt: string;
  model: string;
  textModel: string;
  promptVersion: string;
  promptDigest: string;
  sourceHash: string;
  generatedAt: string;
}

export interface SyncManifest {
  version: 1;
  notes: Record<string, ManifestEntry>;
}

export interface InternalReference {
  targetKey: string;
  label: string;
  targetSlug?: string;
  targetTitle?: string;
  url?: string;
}

export interface ExternalReference {
  label: string;
  domain: string;
  url: string;
}

export interface ReferenceNode {
  slug: string;
  title: string;
  sourceKey: string;
  outgoing: InternalReference[];
  backlinks: Array<{ slug: string; title: string; url: string }>;
  external: ExternalReference[];
  unpublished: Array<{ targetKey: string; label: string }>;
}

export interface ReferenceGraph {
  version: 1;
  nodes: Record<string, ReferenceNode>;
}

export interface SyncOptions {
  category: NoteCategory;
  vaultRoot: string;
  repoRoot: string;
  dryRun?: boolean;
  today?: string;
  acceptCovers?: boolean;
  requireCovers?: boolean;
}

export interface SyncResult {
  category: NoteCategory;
  added: string[];
  updated: string[];
  removed: string[];
  covers: { accepted: string[]; pending: string[]; missing: string[] };
  skipped: Array<{ source: string; reason: "missing publish: true" | "empty note" }>;
  warnings: string[];
  changedPaths: string[];
  manifest: SyncManifest;
  graph: ReferenceGraph;
}

interface SourceNote {
  key: string;
  absolutePath: string;
  category: NoteCategory;
  body: string;
  data: Record<string, unknown>;
  title: string;
  aliases: string[];
  publish: boolean;
  modifiedAt: string;
}

export interface CoverCandidate {
  input: CoverInput;
  explicitCover: boolean;
  generatedCover: boolean;
}

interface PlannedAsset {
  publicPath: string;
  repoPath: string;
  bytes: Uint8Array;
  digest: string;
}

interface TransformResult {
  markdown: string;
  outgoing: InternalReference[];
  external: ExternalReference[];
  unpublished: Array<{ targetKey: string; label: string }>;
  assets: PlannedAsset[];
  warnings: string[];
}

const JOURNAL_DIRECTORY = "50-其他/杂谈";
const SKIPPED_DIRECTORIES = new Set([".git", ".obsidian", "templates"]);
const IMAGE_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg", ".avif"]);

function normalizeRelative(value: string): string {
  return value.split(path.sep).join("/").replace(/^\.\//, "");
}

function categoryForKey(key: string): NoteCategory {
  return key === JOURNAL_DIRECTORY || key.startsWith(`${JOURNAL_DIRECTORY}/`)
    ? "journal"
    : "technical";
}

function shouldWalkDirectory(name: string): boolean {
  return !SKIPPED_DIRECTORIES.has(name) && !name.startsWith(".");
}

async function listMarkdownFiles(root: string): Promise<string[]> {
  const results: string[] = [];

  async function walk(current: string): Promise<void> {
    for (const entry of await readdir(current, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (shouldWalkDirectory(entry.name)) await walk(path.join(current, entry.name));
        continue;
      }
      if (entry.isFile() && entry.name.toLowerCase().endsWith(".md")) {
        results.push(path.join(current, entry.name));
      }
    }
  }

  await walk(root);
  return results.sort((a, b) => a.localeCompare(b));
}

export function parseFrontmatter(source: string): {
  data: Record<string, unknown>;
  body: string;
} {
  if (!source.startsWith("---\n") && !source.startsWith("---\r\n")) {
    return { data: {}, body: source };
  }

  const match = source.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (!match) throw new Error("Frontmatter is missing a closing --- delimiter.");
  const parsed = parseYaml(match[1]) ?? {};
  if (typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Frontmatter must be a YAML object.");
  }
  return { data: parsed as Record<string, unknown>, body: source.slice(match[0].length) };
}

function stringArray(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String).map((item) => item.trim()).filter(Boolean);
  if (typeof value === "string" && value.trim()) return [value.trim()];
  return [];
}

function firstHeading(body: string): string | undefined {
  return body.match(/^#\s+(.+)$/m)?.[1]?.trim();
}

function stripMarkdown(value: string): string {
  return value
    .replace(/!?(?:\[\[)([^\]|#^]+)(?:[^\]]*)\]\]/g, "$1")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[`*_>#~]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function descriptionFromBody(body: string): string {
  const withoutFences = body.replace(/```[\s\S]*?```/g, "");
  const paragraphs = withoutFences.split(/\r?\n\s*\r?\n/);
  for (const paragraph of paragraphs) {
    if (/^\s*(#|[-*+]\s|\d+\.\s|\||>|!\[)/.test(paragraph)) continue;
    const cleaned = stripMarkdown(paragraph);
    if (cleaned) return cleaned.length > 160 ? `${cleaned.slice(0, 157).trimEnd()}...` : cleaned;
  }
  return "A note published from the working notebook.";
}

export function slugifyNote(value: string): string {
  const normalized = value
    .normalize("NFKC")
    .trim()
    .toLowerCase()
    .replace(/[\\/]+/g, "-")
    .replace(/[\s_]+/g, "-")
    .replace(/[^\p{Letter}\p{Number}-]+/gu, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-|-$/g, "");
  if (!normalized) throw new Error(`Cannot derive a slug from "${value}".`);
  return normalized;
}

function headingSlug(value: string): string {
  return slugifyNote(value.replace(/^\^/, "block-"));
}

async function scanVault(vaultRoot: string): Promise<Map<string, SourceNote>> {
  if (!existsSync(vaultRoot)) throw new Error(`Obsidian vault does not exist: ${vaultRoot}`);
  const notes = new Map<string, SourceNote>();

  for (const absolutePath of await listMarkdownFiles(vaultRoot)) {
    const key = normalizeRelative(path.relative(vaultRoot, absolutePath));
    const raw = await readFile(absolutePath, "utf8");
    const { data, body } = parseFrontmatter(raw);
    const fileStat = await stat(absolutePath);
    const title = String(data.title || firstHeading(body) || path.basename(key, path.extname(key))).trim();
    notes.set(key, {
      key,
      absolutePath,
      category: categoryForKey(key),
      body,
      data,
      title,
      aliases: stringArray(data.aliases),
      publish: data.publish === true && body.trim().length > 0,
      modifiedAt: fileStat.mtime.toISOString().slice(0, 10),
    });
  }

  return notes;
}

function coverInputForNote(note: SourceNote, slug: string, description?: string): CoverInput {
  return {
    source: note.key,
    slug,
    title: note.title,
    description: description ?? String(note.data.description || descriptionFromBody(note.body)),
    category: note.category,
    tags: stringArray(note.data.tags),
    body: note.body,
  };
}

async function readJson<T>(file: string, fallback: T): Promise<T> {
  if (!existsSync(file)) return fallback;
  return JSON.parse(await readFile(file, "utf8")) as T;
}

function resolverKeys(note: SourceNote): string[] {
  const withoutExtension = note.key.replace(/\.md$/i, "");
  return [
    note.key,
    withoutExtension,
    path.posix.basename(withoutExtension),
    note.title,
    ...note.aliases,
  ].map((item) => item.normalize("NFKC").toLowerCase());
}

function buildSourceResolver(notes: Map<string, SourceNote>): Map<string, SourceNote[]> {
  const resolver = new Map<string, SourceNote[]>();
  for (const note of notes.values()) {
    for (const key of resolverKeys(note)) {
      const matches = resolver.get(key) ?? [];
      if (!matches.includes(note)) matches.push(note);
      resolver.set(key, matches);
    }
  }
  return resolver;
}

function resolveNoteTarget(
  rawTarget: string,
  source: SourceNote,
  resolver: Map<string, SourceNote[]>,
): SourceNote | undefined {
  const target = rawTarget.split("#", 1)[0].trim();
  const normalized = target.normalize("NFKC").toLowerCase();
  const relative = normalizeRelative(
    path.posix.normalize(path.posix.join(path.posix.dirname(source.key), target)),
  ).replace(/\.md$/i, "");
  const candidates = [normalized, normalized.replace(/\.md$/i, ""), relative.toLowerCase()];
  for (const candidate of candidates) {
    const matches = resolver.get(candidate);
    if (matches?.length === 1) return matches[0];
    if (matches && matches.length > 1) {
      throw new Error(`Ambiguous Wiki Link "${rawTarget}" in ${source.key}.`);
    }
  }
  return undefined;
}

function parseWikiTarget(value: string): { target: string; label: string; fragment?: string } {
  const [targetPart, alias] = value.split("|", 2);
  const hashIndex = targetPart.indexOf("#");
  const target = (hashIndex >= 0 ? targetPart.slice(0, hashIndex) : targetPart).trim();
  const fragmentRaw = hashIndex >= 0 ? targetPart.slice(hashIndex + 1).trim() : undefined;
  const fallbackLabel = fragmentRaw?.replace(/^\^/, "") || path.posix.basename(target) || target;
  return {
    target,
    label: (alias || fallbackLabel).trim(),
    fragment: fragmentRaw ? headingSlug(fragmentRaw) : undefined,
  };
}

function isHttpUrl(value: string): boolean {
  return /^https?:\/\//i.test(value);
}

function canonicalNoteUrl(slug: string, fragment?: string): string {
  return `${blogOrigin}/notes/${encodeURIComponent(slug)}/${fragment ? `#${fragment}` : ""}`;
}

function relativeNoteUrl(slug: string, fragment?: string): string {
  return `/notes/${encodeURIComponent(slug)}${fragment ? `#${fragment}` : ""}`;
}

function uniqueBy<T>(items: T[], key: (item: T) => string): T[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const value = key(item);
    if (seen.has(value)) return false;
    seen.add(value);
    return true;
  });
}

function assetFilename(original: string, index: number): string {
  const extension = path.extname(original).toLowerCase();
  const base = slugifyNote(path.basename(original, extension) || `image-${index + 1}`);
  return `${String(index + 1).padStart(2, "0")}-${base}${extension || ".png"}`;
}

async function findAttachment(vaultRoot: string, source: SourceNote, target: string): Promise<string> {
  const cleanTarget = decodeURIComponent(target).split("#", 1)[0];
  const root = await realpath(vaultRoot);
  const withinVault = async (file: string) => {
    const actual = await realpath(file);
    if (!actual.startsWith(root + path.sep)) throw new Error("附件必须位于当前仓库内。");
    return actual;
  };
  const direct = [
    path.resolve(path.dirname(source.absolutePath), cleanTarget),
    path.resolve(vaultRoot, cleanTarget),
    path.resolve(vaultRoot, "assets", cleanTarget),
  ];
  for (const candidate of direct) {
    if (existsSync(candidate) && (await stat(candidate)).isFile()) return withinVault(candidate);
  }

  const basename = path.basename(cleanTarget);
  const matches: string[] = [];
  async function walk(current: string): Promise<void> {
    for (const entry of await readdir(current, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (shouldWalkDirectory(entry.name)) await walk(path.join(current, entry.name));
      } else if (entry.isFile() && entry.name === basename) {
        matches.push(path.join(current, entry.name));
      }
    }
  }
  await walk(vaultRoot);
  if (matches.length === 1) return withinVault(matches[0]);
  if (matches.length > 1) throw new Error(`Attachment "${target}" is ambiguous in ${source.key}.`);
  throw new Error(`Attachment "${target}" referenced by ${source.key} was not found.`);
}

function decodeDataUri(uri: string): { extension: string; bytes: Uint8Array } {
  const match = uri.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,([\s\S]+)$/);
  if (!match) throw new Error("Only base64 image data URIs are supported.");
  const extensions: Record<string, string> = {
    "image/png": ".png",
    "image/jpeg": ".jpg",
    "image/gif": ".gif",
    "image/webp": ".webp",
    "image/svg+xml": ".svg",
    "image/avif": ".avif",
  };
  const extension = extensions[match[1]];
  if (!extension) throw new Error(`Unsupported data URI type: ${match[1]}`);
  return { extension, bytes: Buffer.from(match[2], "base64") };
}

async function transformMarkdown(args: {
  selectedOnly?: boolean;
  source: SourceNote;
  slug: string;
  vaultRoot: string;
  repoRoot: string;
  resolver: Map<string, SourceNote[]>;
  entries: Record<string, ManifestEntry>;
}): Promise<TransformResult> {
  const { source, slug, vaultRoot, repoRoot, resolver, entries } = args;
  const processor = unified().use(remarkParse).use(remarkStringify, {
    bullet: "-",
    fences: true,
    listItemIndent: "one",
  });
  const tree = processor.parse(source.body) as any;
  const outgoing: InternalReference[] = [];
  const external: ExternalReference[] = [];
  const unpublished: Array<{ targetKey: string; label: string }> = [];
  const assets: PlannedAsset[] = [];
  const warnings: string[] = [];

  const activeBySource = new Map(Object.values(entries).map((entry) => [entry.source, entry]));

  async function addAsset(target: string, alt: string, dataUri?: string): Promise<any> {
    let extension = path.extname(target).toLowerCase();
    let bytes: Uint8Array;
    if (dataUri) {
      const decoded = decodeDataUri(dataUri);
      extension = decoded.extension;
      bytes = decoded.bytes;
    } else {
      const sourcePath = await findAttachment(vaultRoot, source, target);
      extension = path.extname(sourcePath).toLowerCase();
      if (!IMAGE_EXTENSIONS.has(extension)) {
        throw new Error(`Unsupported image attachment "${target}" in ${source.key}.`);
      }
      bytes = await readFile(sourcePath);
    }
    if (args.selectedOnly) {
      if (extension === ".svg") throw new Error("请把 SVG 导出为 PNG 后再发布。");
      const { default: sharp } = await import("sharp");
      bytes = await sharp(bytes, { animated: true }).webp({ quality: 90 }).toBuffer();
      extension = ".webp";
    }
    const stem = args.selectedOnly ? "image" : path.basename(target, path.extname(target)) || "image";
    const filename = assetFilename(stem + extension, assets.length);
    const repoPath = normalizeRelative(path.join("public", "assets", "notes", slug, filename));
    const publicPath = `/${normalizeRelative(path.join("assets", "notes", slug, filename))}`;
    assets.push({ repoPath, publicPath, bytes, digest: digest(bytes) });
    return { type: "image", url: publicPath, alt: alt || (args.selectedOnly ? "" : path.basename(target, path.extname(target))) };
  }

  async function convertText(value: string): Promise<any[]> {
    const nodes: any[] = [];
    const regex = /(!?)\[\[([^\]]+)\]\]|https?:\/\/[^\s<>]+/g;
    let cursor = 0;
    for (const match of value.matchAll(regex)) {
      const index = match.index ?? 0;
      if (index > cursor) nodes.push({ type: "text", value: value.slice(cursor, index) });
      if (match[0].startsWith("http")) {
        const url = match[0].replace(/[.,;:!?]+$/, "");
        nodes.push({ type: "link", url, children: [{ type: "text", value: url }] });
        external.push({ label: url, domain: new URL(url).hostname, url });
        const trailing = match[0].slice(url.length);
        if (trailing) nodes.push({ type: "text", value: trailing });
      } else {
        const embedded = match[1] === "!";
        const parsed = parseWikiTarget(match[2]);
        const targetNote = resolveNoteTarget(parsed.target, source, resolver);
        if (embedded && (!targetNote || IMAGE_EXTENSIONS.has(path.extname(parsed.target).toLowerCase()))) {
          const alt = args.selectedOnly && !match[2].includes("|") ? "" : parsed.label;
          nodes.push(await addAsset(parsed.target, alt));
        } else if (targetNote) {
          const targetEntry = activeBySource.get(targetNote.key);
          if (targetEntry) {
            const url = relativeNoteUrl(targetEntry.slug, parsed.fragment);
            nodes.push({ type: "link", url, children: [{ type: "text", value: parsed.label }] });
            outgoing.push({
              targetKey: targetNote.key,
              targetSlug: targetEntry.slug,
              targetTitle: targetEntry.title,
              label: parsed.label,
              url: canonicalNoteUrl(targetEntry.slug, parsed.fragment),
            });
          } else {
            nodes.push({ type: "text", value: parsed.label });
            unpublished.push({ targetKey: targetNote.key, label: parsed.label });
            warnings.push(`${source.key}: "${parsed.label}" points to an unpublished note.`);
          }
        } else {
          nodes.push({ type: "text", value: parsed.label });
          unpublished.push({ targetKey: parsed.target, label: parsed.label });
          warnings.push(`${source.key}: Wiki Link "${parsed.target}" could not be resolved.`);
        }
      }
      cursor = index + match[0].length;
    }
    if (cursor < value.length) nodes.push({ type: "text", value: value.slice(cursor) });

    const finalNodes: any[] = [];
    for (const node of nodes) {
      if (node.type === "text") {
        const blockMatch = node.value.match(/^(.*?)(?:\s+)?\^([A-Za-z0-9-]+)$/);
        if (blockMatch) {
          if (blockMatch[1]) finalNodes.push({ type: "text", value: blockMatch[1] });
          finalNodes.push({ type: "html", value: `<span id="block-${blockMatch[2]}"></span>` });
          continue;
        }
      }
      finalNodes.push(node);
    }
    return finalNodes;
  }

  async function walk(node: any): Promise<void> {
    if (args.selectedOnly) {
      if (node.type === "html" || node.type === "definition") {
        throw new Error("请把 HTML 和引用式链接改成普通 Markdown 后再发布。");
      }
      if (node.type === "link" && !/^(?:https?:\/\/|#|\/notes\/)/i.test(node.url)) {
        throw new Error("正文里还有本地链接。请改成公开网址或已发布文章的双链。");
      }
      if (node.type === "image" && /^(?:https?:|\/)/i.test(node.url)) {
        throw new Error("请使用仓库内的相对图片路径，以便离线预览。");
      }
    }
    if (!node || node.type === "code" || node.type === "inlineCode" || node.type === "html") return;
    if (node.type === "link" && isHttpUrl(node.url)) {
      const label = stripMarkdown((node.children ?? []).map((child: any) => child.value ?? "").join("")) || node.url;
      external.push({ label, domain: new URL(node.url).hostname, url: node.url });
    }
    if (node.type === "image") {
      if (node.url.startsWith("data:image/")) {
        Object.assign(node, await addAsset("embedded-image.png", node.alt ?? "", node.url));
      } else if (!isHttpUrl(node.url) && !node.url.startsWith("/")) {
        Object.assign(node, await addAsset(node.url, node.alt ?? ""));
      }
      return;
    }
    if (!Array.isArray(node.children)) return;
    const nextChildren: any[] = [];
    for (const child of node.children) {
      if (child.type === "text") nextChildren.push(...(await convertText(child.value)));
      else {
        await walk(child);
        nextChildren.push(child);
      }
    }
    node.children = nextChildren;
  }

  await walk(tree);
  if (tree.children?.[0]?.type === "heading" && tree.children[0].depth === 1) {
    const heading = stripMarkdown(tree.children[0].children?.map((child: any) => child.value ?? "").join("") ?? "");
    if (heading === source.title) tree.children.shift();
  }

  return {
    markdown: String(processor.stringify(tree)).replace(/\n{3,}/g, "\n\n").trim() + "\n",
    outgoing: uniqueBy(outgoing, (item) => `${item.targetKey}|${item.url}`),
    external: uniqueBy(external, (item) => item.url),
    unpublished: uniqueBy(unpublished, (item) => `${item.targetKey}|${item.label}`),
    assets,
    warnings: uniqueBy(warnings, (item) => item),
  };
}

// A single-note preview can only resolve links against the published collection.
// It never scans the vault for other Markdown files or rewrites its sync manifest.
export async function prepareEdition(repoRoot: string, file: string, today: string) {
  const absolutePath = await realpath(file);
  if (!/\.md$/i.test(absolutePath)) throw new Error("请选择一篇 Markdown 笔记。");
  const { data, body } = parseFrontmatter(await readFile(absolutePath, "utf8"));
  if (!body.trim() || data.draft === true || data.publish === false) {
    throw new Error("这篇笔记为空或被标记为草稿。请先确认正文和发布状态。");
  }
  if (body.includes("%%")) throw new Error("正文含有 Obsidian 私人批注，请先移除。");
  let vaultRoot = path.dirname(absolutePath);
  while (!existsSync(path.join(vaultRoot, ".obsidian"))) {
    const parent = path.dirname(vaultRoot);
    if (parent === vaultRoot) {
      vaultRoot = path.dirname(absolutePath);
      break;
    }
    vaultRoot = parent;
  }
  const key = normalizeRelative(path.relative(vaultRoot, absolutePath));
  const name = path.basename(file, path.extname(file));
  const manifest = await readJson<SyncManifest>(path.join(repoRoot, "scripts/obsidian-notes-manifest.json"), emptyManifest());
  const legacy = Object.values(manifest.notes).find(entry => entry.source === key);
  const slug = slugifyNote(String(data.slug || legacy?.slug || name));
  const title = String(data.title || firstHeading(body) || name).trim();
  const category = data.category ?? legacy?.category ?? "journal";
  if (category !== "technical" && category !== "journal") throw new Error("分类应为 technical 或 journal。");
  const source: SourceNote = {
    key, title, category, absolutePath, body, data, aliases: [], publish: true, modifiedAt: today,
  };
  const folder = path.join(repoRoot, "src/content/notes");
  const publicNotes = new Map<string, SourceNote>();
  const entries: Record<string, ManifestEntry> = Object.create(null);
  for (const filename of await listMarkdownFiles(folder)) {
    const existing = parseFrontmatter(await readFile(filename, "utf8")).data;
    const id = path.basename(filename, ".md");
    if (id === slug && existing.selectedEdition !== true && legacy?.slug !== slug) {
      throw new Error("网址已被其他文章使用。请用 slug 指定新网址，原文章会保留。");
    }
    if (existing.draft === true) continue;
    const published = { ...source, key: id + ".md", title: String(existing.title) };
    publicNotes.set(published.key, published);
    entries[id] = {
      slug: id, source: published.key, title: published.title, aliases: [], category,
      publishedAt: String(existing.publishedAt), updatedAt: String(existing.updatedAt || existing.publishedAt),
      output: normalizeRelative(path.relative(repoRoot, filename)), assets: [], digest: "",
    };
  }
  const result = await transformMarkdown({
    selectedOnly: true, source, slug, vaultRoot, repoRoot, resolver: buildSourceResolver(publicNotes), entries,
  });
  if (result.unpublished.length > 0 || /!?\[\[[^\]]+\]\]/.test(result.markdown)) {
    throw new Error("存在未公开的双链。请改成可以公开的正文或已发布文章的链接。");
  }
  if (!result.markdown.trim()) throw new Error("去掉标题后还没有正文。");
  const previous = entries[slug];
  const metadata = {
    title, category, selectedEdition: true,
    description: String(data.description || descriptionFromBody(result.markdown)),
    publishedAt: previous?.publishedAt || today, updatedAt: today,
    tags: stringArray(data.tags), draft: false,
    ...(result.assets.length ? { cover: result.assets[0].publicPath, coverAlt: title } : {}),
  };
  const markdown = `---\n${stringifyYaml(metadata).trim()}\n---\n\n${result.markdown}`;
  const version = digest(markdown + JSON.stringify(result.assets.map(asset => asset.digest)));
  return { slug, title, markdown, version, assets: result.assets, updating: Boolean(previous) };
}

function outputFrontmatter(source: SourceNote, entry: ManifestEntry, description: string): string {
  const data: Record<string, unknown> = {
    title: entry.title,
    description,
    publishedAt: entry.publishedAt,
    updatedAt: entry.updatedAt,
    category: entry.category,
    tags: stringArray(source.data.tags),
    draft: false,
  };
  for (const key of ["cover", "coverAlt", "accent"] as const) {
    if (typeof source.data[key] === "string" && source.data[key]) data[key] = source.data[key];
  }
  if (entry.cover && !(typeof source.data.cover === "string" && source.data.cover)) {
    data.cover = entry.cover.publicPath;
    data.coverAlt = entry.cover.alt;
  }
  return `---\n${stringifyYaml(data).trim()}\n---\n\n`;
}

function digest(value: string | Uint8Array): string {
  return createHash("sha256").update(value).digest("hex");
}

async function removeIfExists(absolutePath: string, dryRun: boolean): Promise<void> {
  if (!existsSync(absolutePath) || dryRun) return;
  await rm(absolutePath, { recursive: true, force: true });
}

async function writeText(absolutePath: string, content: string, dryRun: boolean): Promise<void> {
  if (dryRun) return;
  await mkdir(path.dirname(absolutePath), { recursive: true });
  await writeFile(absolutePath, content, "utf8");
}

function emptyManifest(): SyncManifest {
  return { version: 1, notes: {} };
}

function emptyGraph(): ReferenceGraph {
  return { version: 1, nodes: {} };
}

export async function listCoverCandidates(options: {
  category: NoteCategory;
  vaultRoot: string;
  repoRoot: string;
}): Promise<CoverCandidate[]> {
  const manifestPath = path.join(options.repoRoot, "scripts", "obsidian-notes-manifest.json");
  const manifest = await readJson<SyncManifest>(manifestPath, emptyManifest());
  const sourceNotes = await scanVault(options.vaultRoot);
  const candidates: CoverCandidate[] = [];
  for (const note of sourceNotes.values()) {
    if (note.category !== options.category || !note.publish) continue;
    const previous = Object.values(manifest.notes).find((entry) => entry.source === note.key);
    const slug = slugifyNote(String(note.data.slug || previous?.slug || path.basename(note.key, ".md")));
    candidates.push({
      input: coverInputForNote(note, slug),
      explicitCover: typeof note.data.cover === "string" && Boolean(note.data.cover),
      generatedCover: Boolean(previous?.cover),
    });
  }
  return candidates.sort((a, b) => a.input.slug.localeCompare(b.input.slug));
}

async function resolveGeneratedCover(args: {
  note: SourceNote;
  entry: ManifestEntry;
  previous?: ManifestEntry;
  description: string;
  repoRoot: string;
  acceptCovers: boolean;
}): Promise<{ asset?: PlannedAsset; accepted: boolean; pending: boolean; missing: boolean }> {
  const { note, entry, previous, description, repoRoot, acceptCovers } = args;
  if (typeof note.data.cover === "string" && note.data.cover) {
    delete entry.cover;
    return { accepted: false, pending: false, missing: false };
  }

  const input = coverInputForNote(note, entry.slug, description);
  const preview = await readCoverPreview(repoRoot, entry.slug);
  const previewIsNew = Boolean(
    preview && (!previous?.cover || previous.cover.promptDigest !== preview.promptDigest),
  );
  let cover = previous?.cover;
  let bytes: Uint8Array | undefined;
  let accepted = false;

  if (preview && acceptCovers) {
    if (preview.source !== note.key) throw new Error(`Cover preview source does not match ${note.key}.`);
    if (preview.sourceHash !== coverSourceHash(input)) {
      throw new Error(`Cover preview for ${entry.slug} is stale; regenerate it before publishing.`);
    }
    bytes = await readFile(coverCachePaths(repoRoot, entry.slug).image);
    cover = {
      repoPath: normalizeRelative(path.join("public", "assets", "notes", entry.slug, "cover.webp")),
      publicPath: `/${normalizeRelative(path.join("assets", "notes", entry.slug, "cover.webp"))}`,
      alt: preview.visualBrief.alt,
      model: preview.model,
      textModel: preview.textModel,
      promptVersion: preview.promptVersion,
      promptDigest: preview.promptDigest,
      sourceHash: preview.sourceHash,
      generatedAt: preview.generatedAt,
    };
    accepted = !previous?.cover || previous.cover.promptDigest !== cover.promptDigest;
  } else if (cover) {
    if (!existsSync(path.join(repoRoot, cover.repoPath))) {
      throw new Error(`Generated cover is missing for ${entry.slug}: ${cover.repoPath}`);
    }
    bytes = await readFile(path.join(repoRoot, cover.repoPath));
  }

  entry.cover = cover;
  if (!cover || !bytes) {
    return { accepted: false, pending: previewIsNew, missing: !preview };
  }
  return {
    asset: {
      repoPath: cover.repoPath,
      publicPath: cover.publicPath,
      bytes,
      digest: digest(bytes),
    },
    accepted,
    pending: previewIsNew && !acceptCovers,
    missing: false,
  };
}

export async function syncObsidianNotes(options: SyncOptions): Promise<SyncResult> {
  const dryRun = options.dryRun ?? false;
  const today = options.today ?? new Date().toISOString().slice(0, 10);
  const manifestPath = path.join(options.repoRoot, "scripts", "obsidian-notes-manifest.json");
  const graphPath = path.join(options.repoRoot, "src", "data", "note-references.json");
  const previousManifest = await readJson<SyncManifest>(manifestPath, emptyManifest());
  const previousGraph = await readJson<ReferenceGraph>(graphPath, emptyGraph());
  const manifest: SyncManifest = JSON.parse(JSON.stringify(previousManifest));
  const sourceNotes = await scanVault(options.vaultRoot);
  const resolver = buildSourceResolver(sourceNotes);
  const selected = [...sourceNotes.values()].filter((note) => note.category === options.category && note.publish);
  const selectedSources = new Set(selected.map((note) => note.key));
  const previouslyManagedSources = new Set(
    Object.values(previousManifest.notes)
      .filter((entry) => entry.category === options.category)
      .map((entry) => entry.source),
  );
  const skipped = [...sourceNotes.values()]
    .filter((note) => note.category === options.category && !note.publish && !previouslyManagedSources.has(note.key))
    .map((note) => ({
      source: note.key,
      reason: (note.body.trim().length === 0 ? "empty note" : "missing publish: true") as
        | "missing publish: true"
        | "empty note",
    }));
  const removedEntries = Object.values(manifest.notes).filter(
    (entry) => entry.category === options.category && !selectedSources.has(entry.source),
  );
  const removed: string[] = [];
  const changedPaths = new Set<string>();

  for (const entry of removedEntries) {
    removed.push(entry.slug);
    delete manifest.notes[entry.slug];
    changedPaths.add(entry.output);
    for (const asset of entry.assets) changedPaths.add(asset);
  }

  const slugOwners = new Map<string, string>();
  for (const entry of Object.values(manifest.notes)) slugOwners.set(entry.slug, entry.source);

  for (const note of selected) {
    const previous = Object.values(previousManifest.notes).find((entry) => entry.source === note.key);
    const slug = slugifyNote(String(note.data.slug || previous?.slug || path.basename(note.key, ".md")));
    const owner = slugOwners.get(slug);
    if (owner && owner !== note.key) throw new Error(`Slug "${slug}" is already used by ${owner}.`);
    const output = normalizeRelative(path.join("src", "content", "notes", `${slug}.md`));
    if (existsSync(path.join(options.repoRoot, output)) && !previous) {
      throw new Error(`Refusing to overwrite unmanaged note: ${output}`);
    }
    manifest.notes[slug] = {
      source: note.key,
      category: options.category,
      slug,
      title: note.title,
      aliases: note.aliases,
      publishedAt: String(note.data.publishedAt || previous?.publishedAt || today),
      updatedAt: String(note.data.updatedAt || note.modifiedAt),
      output,
      assets: previous?.assets ?? [],
      digest: previous?.digest ?? "",
    };
    slugOwners.set(slug, note.key);
  }

  const transformedBySlug = new Map<string, TransformResult>();
  const renderedBySlug = new Map<string, string>();
  const warnings: string[] = [];
  const covers = { accepted: [] as string[], pending: [] as string[], missing: [] as string[] };

  for (const entry of Object.values(manifest.notes)) {
    const note = sourceNotes.get(entry.source);
    if (!note) continue;
    const transformed = await transformMarkdown({
      source: note,
      slug: entry.slug,
      vaultRoot: options.vaultRoot,
      repoRoot: options.repoRoot,
      resolver,
      entries: manifest.notes,
    });
    transformedBySlug.set(entry.slug, transformed);
    warnings.push(...transformed.warnings);
    if (note.category === options.category && selectedSources.has(note.key)) {
      const description = String(note.data.description || descriptionFromBody(transformed.markdown));
      const coverResult = await resolveGeneratedCover({
        note,
        entry,
        previous: previousManifest.notes[entry.slug],
        description,
        repoRoot: options.repoRoot,
        acceptCovers: options.acceptCovers ?? false,
      });
      if (coverResult.asset) transformed.assets.unshift(coverResult.asset);
      if (coverResult.accepted) covers.accepted.push(entry.slug);
      if (coverResult.pending) covers.pending.push(entry.slug);
      if (coverResult.missing) covers.missing.push(entry.slug);
      const rendered = `${outputFrontmatter(note, entry, description)}<!-- Generated from Obsidian. Edit the source note, not this file. -->\n\n${transformed.markdown}`;
      renderedBySlug.set(entry.slug, rendered);
      entry.assets = transformed.assets.map((asset) => asset.repoPath);
      entry.digest = digest(rendered + JSON.stringify(transformed.assets.map((asset) => [asset.repoPath, asset.digest])));
    }
  }

  if (options.requireCovers && covers.pending.length && !options.acceptCovers) {
    throw new Error(
      `Cover previews await review for: ${covers.pending.join(", ")}. Rerun with --accept-covers after reviewing them.`,
    );
  }
  if (options.requireCovers && covers.missing.length) {
    throw new Error(
      `Cover previews are missing for: ${covers.missing.join(", ")}. Run the matching notes:covers command first.`,
    );
  }

  const graph: ReferenceGraph = { version: 1, nodes: {} };
  for (const entry of Object.values(manifest.notes)) {
    const transformed = transformedBySlug.get(entry.slug);
    const oldNode = previousGraph.nodes[entry.slug];
    graph.nodes[entry.slug] = {
      slug: entry.slug,
      title: entry.title,
      sourceKey: entry.source,
      outgoing: transformed?.outgoing ?? oldNode?.outgoing ?? [],
      backlinks: [],
      external: transformed?.external ?? oldNode?.external ?? [],
      unpublished: transformed?.unpublished ?? oldNode?.unpublished ?? [],
    };
  }
  for (const node of Object.values(graph.nodes)) {
    for (const reference of node.outgoing) {
      if (!reference.targetSlug || !graph.nodes[reference.targetSlug]) continue;
      graph.nodes[reference.targetSlug].backlinks.push({
        slug: node.slug,
        title: node.title,
        url: canonicalNoteUrl(node.slug),
      });
    }
  }
  for (const node of Object.values(graph.nodes)) {
    node.backlinks = uniqueBy(node.backlinks, (item) => item.slug).sort((a, b) => a.title.localeCompare(b.title));
  }

  // Apply filesystem mutations only after every selected note and reference has
  // parsed successfully. This keeps strict conversion failures transactional.
  for (const entry of removedEntries) {
    await removeIfExists(path.join(options.repoRoot, entry.output), dryRun);
    await removeIfExists(path.join(options.repoRoot, "public", "assets", "notes", entry.slug), dryRun);
  }

  const added: string[] = [];
  const updated: string[] = [];
  for (const [slug, rendered] of renderedBySlug) {
    const entry = manifest.notes[slug];
    const previous = previousManifest.notes[slug];
    const changed = !previous || previous.digest !== entry.digest;
    if (!changed) continue;
    (previous ? updated : added).push(slug);
    changedPaths.add(entry.output);
    for (const asset of previous?.assets ?? []) changedPaths.add(asset);
    for (const asset of entry.assets) changedPaths.add(asset);
    await removeIfExists(path.join(options.repoRoot, "public", "assets", "notes", slug), dryRun);
    await writeText(path.join(options.repoRoot, entry.output), rendered, dryRun);
    if (!dryRun) {
      for (const asset of transformedBySlug.get(slug)!.assets) {
        const absoluteAsset = path.join(options.repoRoot, asset.repoPath);
        await mkdir(path.dirname(absoluteAsset), { recursive: true });
        await writeFile(absoluteAsset, asset.bytes);
      }
    }
  }

  const manifestJson = `${JSON.stringify(manifest, null, 2)}\n`;
  const graphJson = `${JSON.stringify(graph, null, 2)}\n`;
  const previousManifestJson = `${JSON.stringify(previousManifest, null, 2)}\n`;
  const previousGraphJson = `${JSON.stringify(previousGraph, null, 2)}\n`;
  if (manifestJson !== previousManifestJson) {
    changedPaths.add(normalizeRelative(path.relative(options.repoRoot, manifestPath)));
    await writeText(manifestPath, manifestJson, dryRun);
  }
  if (graphJson !== previousGraphJson) {
    changedPaths.add(normalizeRelative(path.relative(options.repoRoot, graphPath)));
    await writeText(graphPath, graphJson, dryRun);
  }

  return {
    category: options.category,
    added,
    updated,
    removed,
    covers,
    skipped,
    warnings: uniqueBy(warnings, (item) => item),
    changedPaths: [...changedPaths].sort(),
    manifest,
    graph,
  };
}

export function referenceGraphForSlug(graph: ReferenceGraph, slug: string): ReferenceNode | undefined {
  return graph.nodes[slug];
}
