import { mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { blogRoutes } from "./blog/urls.mjs";
import { build } from "esbuild";

const source = fileURLToPath(new URL(".", import.meta.url));
const output = resolve(source, "../../.output/zxai-trade");
// Only these endpoints may run server-side code on the public site.
const entries = [
  "api/briefings/latest.js",
  "api/public/status.js",
  "api/market/[[path]].ts",
  "api/private/session.ts",
  "api/private/market-agent/[[path]].ts",
  "api/risk/review.ts",
  "api/holdings/parse-draft.ts",
];

await mkdir(output, { recursive: true });
const stage = await mkdtemp(resolve(output, ".functions-build-"));
try {
  await build({
    absWorkingDir: source,
    entryPoints: ["_middleware.js", ...entries].map(entry => "functions/" + entry),
    outdir: stage,
    outbase: ".",
    bundle: true,
    splitting: true,
    chunkNames: "lib/[name]-[hash]",
    format: "esm",
    platform: "browser",
    target: "es2022",
    logLevel: "warning",
  });
  for (const folder of ["lib", "functions"]) {
    await rm(resolve(output, folder), { recursive: true, force: true });
    await rename(resolve(stage, folder), resolve(output, folder));
  }
  const include = entries.map(entry => "/" + entry.replace(/\.(?:j|t)s$/, "").replace("[[path]]", "*"));
  include.push(...blogRoutes);
  await mkdir(resolve(output, "site"), { recursive: true });
  await writeFile(resolve(output, "site/_routes.json"), JSON.stringify({ version: 1, include, exclude: [] }, null, 2) + "\n");
  console.log(`Built ${entries.length} Pages Functions and blog redirects in ${relative(process.cwd(), output)}`);
} finally {
  await rm(stage, { recursive: true, force: true });
}
