// Hide standalone authoring markers in generated notes. Leave the synced
// Markdown, multi-paragraph quotations, prose and code examples intact.
export const obsidianMarkers = {
  name: "obsidian-markers",
  html(node, ctx) {
    if (node.value.startsWith("<!-- Generated from Obsidian.")) ctx.data.fromObsidian = true;
  },
  blockquote(node, ctx) {
    if (!ctx.data.fromObsidian || node.children.length !== 1) return;
    const [paragraph] = node.children;
    if (paragraph.type !== "paragraph" || paragraph.children.length !== 1) return;
    const [text] = paragraph.children;
    if (text.type === "text" && /^(?:占位\s*)?TBD$/i.test(text.value.trim())) ctx.removeNode(node);
  },
};
