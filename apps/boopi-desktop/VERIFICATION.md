# Nose pocket verification — 2026-09-13

Scope: local macOS Boopi desktop app, first two product directions only.

## Passed

- TypeScript and Cargo checks.
- 11 frontend tests: existing motion plus URI/text selection, opening and Escape,
  durable-save acknowledgement timing, visible failure, and selected-item copy.
- 2 Rust storage tests: independent copies survive original removal, duplicate
  names stay separate, text/link persistence, rejected empty/oversized input,
  rejected directory, no committed item on failed save, traversal ID rejection.
- Desktop release build and full repository production build.
- Astro `/lab/` and Boopi Vite module HTTP checks; development servers available.
- Real built macOS app: nose menu expands; click pins it; collection opens;
  an image saved during this session remains visible across app restarts;
  Finder retrieval selects the saved app-data copy; search displays an empty
  result for a nonmatching query. Screens were inspected through Computer Use.

## Boundaries

The saving gesture that produced that image was not driven or observed by the
agent. Native text/link drops from individual source applications, raw image
pasteboards, multi-display behavior, long-running CPU/battery use, and pointer
passthrough during a Finder drag still need hands-on acceptance. DOM tests are
not a substitute for those native gestures.

Glass is a WebView approximation, not native Apple Liquid Glass. Files are
limited to 256 MB, text to 2 MB; folders and symlinks are rejected. No history,
Accessibility collection, LLM processing, cloud storage, or production service
change is included. The local .app is unsigned for distribution.
