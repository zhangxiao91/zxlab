import { defineConfig } from "astro/config";
import sitemap from "@astrojs/sitemap";
import react from "@astrojs/react";

import { satteri } from "@astrojs/markdown-satteri";
import { obsidianMarkers } from "./scripts/obsidian-markers.mjs";

export default defineConfig({
	markdown: { processor: satteri({ mdastPlugins: [obsidianMarkers] }) },
	site: "https://zx-dx.xyz",
	integrations: [sitemap(), react()],
	vite: {
		resolve: {
			dedupe: ["react", "react-dom"],
		},
		build: {
			rollupOptions: {
				output: {
					// Strudel merges module exports into its evaluation scope at runtime.
					minifyInternalExports: false,
				},
			},
		},
	},
});
