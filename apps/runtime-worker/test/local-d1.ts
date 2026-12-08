import { readFileSync, readdirSync } from "node:fs";
import { Miniflare } from "miniflare";
import { unstable_splitSqlQuery as splitSqlQuery } from "wrangler";

export async function openLocalD1() {
  const worker = new Miniflare({
    modules: true,
    script: "export default { fetch() { return new Response('local'); } };",
    compatibilityDate: "2026-07-25",
    d1Databases: ["DB"],
  });
  try {
    const db = await worker.getD1Database("DB");
    const migrations = new URL("../migrations/", import.meta.url);
    for (const name of readdirSync(migrations).filter((file) => file.endsWith(".sql")).sort()) {
      const sql = readFileSync(new URL(name, migrations), "utf8");
      for (const statement of splitSqlQuery(sql)) await db.prepare(statement).run();
    }
    return { db, dispose: () => worker.dispose() };
  } catch (error) {
    await worker.dispose();
    throw error;
  }
}
