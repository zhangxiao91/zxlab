import { fileURLToPath } from "node:url";
import { defineConfig } from "astro/config";
import { blogOrigin } from "../sites/zxai-trade/blog/urls.mjs";
import base from "../astro.config.mjs";

// Astro also prerenders the original Signal route, which is never published on
// this domain. Keep that route from reading production data during the build.
process.env.PUBLIC_SIGNAL_API_BASE = "";

// Compile the public readers alongside the ordinary site so their layouts,
// CSS, scripts and island renderers belong to the same Astro build.
const publicReaders = {
  name: "zxai-trade-public-readers",
  hooks: {
    "astro:config:setup"({ injectRoute }) {
      for (const page of ["briefing", "status"]) {
        injectRoute({
          pattern: `/_trade/${page}`,
          entrypoint: fileURLToPath(new URL(`../sites/zxai-trade/pages/${page}.astro`, import.meta.url)),
          prerender: true,
        });
      }
    },
  },
};

export default defineConfig({
  ...base,
  site: blogOrigin,
  integrations: [...base.integrations, publicReaders],
});
