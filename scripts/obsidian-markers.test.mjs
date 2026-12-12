import { test } from "node:test";
import assert from "node:assert/strict";
import { createSatteriMarkdownProcessor } from "@astrojs/markdown-satteri";
import { obsidianMarkers } from "./obsidian-markers.mjs";

test("only standalone placeholders in synced Markdown are hidden", async () => {
  const processor = await createSatteriMarkdownProcessor({ mdastPlugins: [obsidianMarkers] });
  const source = "<!-- Generated from Obsidian. Edit the source note, not this file. -->\n\n";
  const sample = "> TBD\n\n> 占位TBD\n\n- 标题\n  > 占位 TBD\n\n正文";
  const { code } = await processor.render(source + sample);
  assert.doesNotMatch(code, /TBD/);
  assert.match(code, /标题/);
  assert.match(code, /正文/);
  assert.match((await processor.render(sample)).code, /占位TBD/);
  for (const value of ["> TBD 代表什么？", "> TBD\n>\n> 还有一段", "> `TBD`", "    > TBD"]) {
    assert.match((await processor.render(source + value)).code, /TBD/);
  }
});
