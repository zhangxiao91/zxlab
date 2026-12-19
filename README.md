
# ZXLab

ZXLab is my personal site for projects, technical notes, and experiments.

The main site is built by hand to understand the frontend architecture,
visual system, content pipeline, and deployment process before using agents
to extend it.

## Tech stack

- Astro
- TypeScript
- Native CSS
- Markdown Content Collections
- Static site generation

## Local development

Install dependencies:

```bash
npm install
```

Start the development server:

```bash
npm run dev
```

Create a production build:

```bash
npm run build
```

The production build first compiles the embedded Vite games, then builds the
Astro site. STONKS is vendored under `apps/stonks/`; Yuzi is pinned as a git
submodule under `apps/yuzi/`. Their static snapshots are written to
`public/lab/<game>/game/` and rendered by same-origin Astro shells.

To refresh the STONKS snapshot, copy the desired upstream revision into
`apps/stonks/` while preserving zxlab's deployment changes in
`apps/stonks/vite.config.ts`, the namespaced autosave key in
`apps/stonks/src/ui/App.tsx`, and the metadata in `apps/stonks/index.html`.
Then run:

```bash
npm install
npm run build:stonks
npm run build
```

Preview the production build locally:

```bash
npm run preview
```

Clone with submodules, or initialize them before installing workspaces:

```bash
git submodule update --init --recursive
```

To refresh Yuzi, update and verify the independent repository first, then pin
the reviewed upstream commit and rebuild the snapshot:

```bash
git -C apps/yuzi fetch origin main
git -C apps/yuzi checkout <reviewed-commit>
npm install
npm run build:yuzi
```

## Project structure

```text
apps/               Cloudflare Workers, bundled apps, and private backend prototypes
functions/          Cloudflare Pages Functions for same-origin server APIs
packages/           Shared Signal and Runtime contracts with runtime validation
services/           Private collectors, bots, and integration bridges
src/
├── components/     Reusable interface components
├── content/        Markdown notes
├── data/           Structured project data
├── lab/            Lab project definitions and lazy experiment modules
├── layouts/        Shared page shells
├── pages/          File-based routes
├── status/         Public status types, providers, and client boundary
└── styles/         Global styles and design tokens
```

Static files that should be copied directly are stored in `public/`. Astro still
builds as a static site; the Function boundary serves sanitized status JSON and
the server-only AI Gateway.

For the top-level system map and ownership boundaries, see
[`ARCHITECTURE.md`](ARCHITECTURE.md).

## AI Gateway

Reusable AI features call `generateAI()` or the incremental `streamAI()` from
`src/lib/ai/client.ts`, which send validated requests to `POST /api/ai/generate`
or `POST /api/ai/stream`. Provider URLs, keys, model IDs,
timeouts, retries, fallback routing, and structured-output parsing remain inside
Cloudflare Pages Functions. The fixed model order is Provider 1 GPT-5.6,
Provider 1 GPT-5.5, Provider 2 GPT-5.5, then DeepSeek V4 Pro.

Copy `.dev.vars.example` to the ignored `.dev.vars` file for Pages-local
development. In Cloudflare Pages, add base URLs and model IDs as runtime
variables and add all API keys plus `AI_GATEWAY_ACCESS_TOKEN` as encrypted
secrets. Production fails closed when neither an access token nor a supported
`AI_RATE_LIMITER` binding is present. Do not expose the access token in browser
code; browser-facing features must use the site's authenticated server boundary.

Implementation details, response examples, fallback rules, and local testing are
documented in [`docs/ai-gateway.md`](docs/ai-gateway.md).

## Main routes

* `/` — Homepage
* `/projects` — Project archive
* `/notes` — Notes archive
* `/briefing` — Latest ZX Signal lead story and supporting briefs
* `/lab` — Interactive experiment index
* `/lab/[slug]` — Isolated experiment container
* `/lab/market` — Live, read-only quotes, bars, news, and announcements
* `/lab/risk` — Local portfolio risk workbench
* `/lab/strudel` — Embedded Strudel live coding playground
* `/lab/stonks` — Desktop-only fictional market simulation
* `/lab/yuzi` — Five-turn generative narrative construction game
* `/status` — Public, privacy-filtered status dashboard
* `/about` — About page

Project and note detail pages are generated from shared data and content
collections.

## Publishing notes from Obsidian

### Publish one saved version on macOS

In a dedicated checkout of `site/zxai-trade`, open `发布笔记.command` and
choose a Markdown file. Save edits in Obsidian to refresh the local preview.
Review the title, URL, images and body, then choose **发布这个版本** to
commit that edition, verify a Pages preview and publish it to `zxai.dev`.
The launcher uses Node 24, GitHub push access and an existing Wrangler login.
Closing the preview leaves the original vault untouched.

The filename supplies the default URL and the first heading supplies the
title. Set `slug` to keep the same URL across renames. The default category is
`journal`. Use `category: technical` for a technical note. The first attached
image becomes the cover. The publisher re-encodes local images as WebP,
discards private frontmatter, and checks Wiki Links against public articles.
It stops on a private link, a private comment, an explicit draft or a file
marked `publish: false`. It never deletes another post when a file is absent.

For local review only, use `npm run notes:desk -- /path/to/note.md --preview-only`
after building the site. This mode disables the publishing endpoint.

### Category sync on beta

Only non-empty notes with `publish: true` in YAML frontmatter are eligible.
Technical notes and journal entries use separate commands:

```bash
npm run notes:publish:technical -- --dry-run
npm run notes:publish:journal -- --dry-run

npm run notes:covers:technical -- --dry-run
npm run notes:covers:journal -- --dry-run
npm run notes:covers:journal

npm run notes:publish:technical
npm run notes:publish:journal
npm run notes:publish:journal -- --accept-covers
```

Remove `--dry-run` only from a clean `beta` worktree. A real publish pulls
`origin/beta` with fast-forward-only semantics, converts the selected category,
validates references and attachments, builds the site, commits generated files,
and pushes the branch. Override the local Vault location with
`OBSIDIAN_VAULT_PATH` when needed.

The minimum source metadata is:

```yaml
---
publish: true
---
```

Optional fields include `title`, `description`, `slug`, `publishedAt`, `tags`,
`aliases`, `cover`, `coverAlt`, and `accent`. Wiki Links become blog URLs when
their target is published; unresolved targets remain visible text and are kept
in the generated relationship graph.

Notes without an explicit `cover` can use the local two-model cover workflow.
The cover commands use `OPENAI_TEXT_*` for the structured visual brief and
`OPENAI_*` for image generation, loading `../.env` only during a real cover
generation run. Generated previews stay in the ignored `.note-cover-cache/`
directory for review. The matching publish command accepts reviewed previews
only when passed `--accept-covers`; the Obsidian vault remains read-only.

## Public site previews

The `zxai-blog` Worker serves `zxai.dev` from the `zxai-trade` Pages project.
Pages redirects legacy pages and public API reads to the new domain.
The old private endpoints still handle authenticated clients on their original
host. The Worker verifies Cloudflare Access for private requests on `zxai.dev`.
Keep the same Access application, audience and team domain on both hosts.
Yuzi also needs the site hostname in Turnstile and the API origin allowlist.

Publish notes with a single Pages deploy. For Worker changes, deploy
`sites/zxai-trade/blog/wrangler.jsonc` with `--env preview` first. Use the
`blog-preview` Pages branch for the preview origin. Run
`node --import tsx --test sites/zxai-trade/{blog/routes,functions}.test.mjs`
to check redirects and API access locally.

From a clean checkout with the Node version in `.node-version`, run:

```bash
git submodule update --init --recursive
npm ci
npm run build:zxai-trade
```

The complete Pages artifact is in `.output/zxai-trade/`. Keep `site/`, `functions/`, and `lib/` together. The committed Turnstile site key identifies the public Yuzi widget. Private runtime credentials stay in Cloudflare.

Pull requests to `beta` build and archive the candidate in GitHub Actions. For a branch in this repository, a separate job publishes only the built files to `zxai-built-pr-<number>`. The `zxai-pr-preview` Pages project's Git integration serves that branch with `site` as its output directory. The Actions run summary contains the URL once the deployed commit, public market data, and private route isolation have been checked. The separate live-data check reports both the preview and upstream status when Signal or Runtime is unavailable. Fork PRs receive the build artifact only.

The preview Pages project gets a single service binding, `ZXAI_PUBLIC_READER`, pointing to the dedicated `zxai-pr-public-reader` Worker. It serves anonymous GETs for Signal, public Status metrics, and market quotes and history. The Worker uses the existing Signal, Runtime, and market service bindings; it has no secrets or public URL. Deploy the reader from reviewed code using `npx wrangler deploy --config sites/zxai-trade/preview-reader/wrangler.jsonc` before enabling its binding in the preview project. PR artifacts do not deploy or change the reader.

Private trading sign-in and the production Turnstile challenge remain scoped to the production hostname. Production releases continue to use the existing `zxai-trade` Pages project.

## Design

The interface is intentionally restrained, editorial, and content-driven.

See:

* `docs/visual-guidelines.md`
* `docs/lab-status.md`
* `AGENTS.md`

## Status

The first hand-built version is under active development.
