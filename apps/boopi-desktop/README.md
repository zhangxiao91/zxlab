# Boopi Desktop

Boopi Desktop is a small, transparent macOS companion built from zxlab's existing
Codex v2 pet atlas. It stays above ordinary windows, keeps its own position and
size, and exposes quiet controls from the menu bar.

## Local development

```bash
npm run check
npm test
npm run dev
```

## Build the macOS app

```bash
npm run build:desktop
```

The unsigned local application is written under
`src-tauri/target/release/bundle/macos/Boopi.app`.

## Controls

- Drag Boopi to move it. The position is restored on the next launch.
- Move the pointer over Boopi to use the sixteen look directions.
- Click Boopi for a short, finite action sequence.
- Use the menu bar icon to hide or show Boopi, enable quiet mode, change size,
  control launch at login, or quit.

No model provider key or zxlab server credential is bundled in the app.

## Nose pocket

Hover over the nose for 320 ms to unfold the glass shortcuts, or click to keep
those shortcuts open. Click again or press Escape to collapse. Recent, collection,
and search share the same local pocket. Drag the body to move Boopi while the
pocket is closed. Transparent space passes mouse events through to the desktop.
The window stays inside the current display when expanded and restores its prior
position on collapse.

Drop files (including image files), plain text, or HTTP(S) links onto the nose.
Files are **copied**, never moved, into the app data directory's `pocket` folder
(`~/Library/Application Support/dev.zxlab.boopi/pocket` on macOS). Each item has an
independent directory, so identical filenames do not overwrite each other. A
complete item directory is renamed into place before success is reported.
Retrieve files with Finder, copy text, or explicitly open links. No dropped file
is automatically executed and no content is uploaded.

Current limits: 256 MB per file, 2 MB per text item; folders and symbolic links
are rejected (compress a folder first). Image files work; promised files and raw
image-only pasteboard data from other applications are not supported yet.
Collection search matches filenames and saved text, not file contents. This
version does not yet include deletion, export/backup management, or thumbnails.

The glass uses translucent WebView surfaces and GSAP separation/retraction; it
is an approximation of the requested Liquid Glass style, not Apple's native
Liquid Glass material or desktop-wide refraction. Reduced motion is respected.
The browser preview uses isolated localStorage for text/link demonstrations and
cannot save native files or reveal them in Finder.

Development-only state sheet: `http://localhost:4175/nose-pocket.preview.html`.
Validation: `npm test`, `cargo test --manifest-path src-tauri/Cargo.toml`,
`npm run check`, and `npm run build:desktop`. Native Finder/pasteboard gestures
must be checked in the built app separately from the simulated DOM tests.
