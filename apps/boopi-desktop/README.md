# Boopi Desktop

A local macOS companion with a nose pocket. Tauri owns the lifecycle, tray,
autostart and Rust storage; AppKit owns the desktop character, gesture zones,
glass panels, clipboard, drag sessions, settings and global hotkeys. The React
surface is retained as a browser-only prototype, not the native app UI.

## Use

- Hover over the nose to unfold three main actions and two custom buttons.
  Click to pin the menu. The menu never moves the pet's foot anchor.
- Drop files, image files, text, links, or PNG/TIFF pasteboard images onto the
  nose. Files are copied, never moved. Success appears only after storage commits.
- Double-click the belly below the nose to copy the latest saved item. Text and
  links are copied verbatim. Files use native file URLs; decodable images also
  provide PNG/TIFF clipboard data. The saved item is not removed.
- Files emerge beneath the enlarged nose. Drag the preview to Finder or another
  app. A successful drag, another belly double-click, or Escape retracts it.
  Canceled drags remain available. There is no automatic dismissal timer.
- Drag the body or belly past a five-point threshold to move the pet.
- Right-click the menu-bar icon and choose **自定义按钮与快捷键…**. The two slots
  support URLs, applications, files/folders, Shortcuts, fixed text, and clipboard
  collection. No background clipboard monitoring or shell action is included.

Global defaults: Control–Option–Command with B (collection), R (retrieve),
S (collect clipboard), 1 and 2 (custom slots). The native settings window allows
changing them and reports conflicts. Within Boopi: Command–F searches, Command–C
copies the selected collection item, arrow keys navigate the table, Escape closes.
The application menu also exposes collection, search, retrieval and settings.

The native settings window also includes **显示身体分段线** (off by default).
With it off, the resting character is drawn in one pass and extended body slices
overlap to avoid raster seams. Menu buttons use clear native glass and scale their
labels together with the surface on a reversible path back into the nose.

## Local data and limits

Existing item IDs and directories remain compatible. Storage is in
`~/Library/Application Support/dev.zxlab.boopi/pocket`. Items commit by renaming a
complete directory, and same-name files remain independent. `interactions.json`
beside `boopi.json` stores the two actions, hotkeys and native foot anchor.

Files are limited to 256 MB, text to 2 MB; folders and symlinks are rejected
(compress folders first). Images above 40 megapixels or those that fail decoding
are copied as files with a visible warning rather than decoded into the clipboard.
Search covers saved text and names, not file contents. No cloud upload, history
collection, Accessibility access, LLM, deletion or backup management is included.

macOS 26 uses NSGlassEffectView/NSGlassEffectContainerView. Earlier macOS versions
use NSVisualEffectView. Reduced motion and reduced transparency are respected.
At a display edge auxiliary panels change placement; extension is capped when
there is no room above the pet, without relocating its foot.

## Development and verification

Requires Apple's command-line SDK and Swift compiler in addition to Rust/Node.
`build.rs` compiles the native Swift module into the application.

```sh
npm run dev:boopi                       # from repository root
npm run check:boopi
npm run test:boopi
apps/boopi-desktop/scripts/test-native.sh
cargo test --manifest-path apps/boopi-desktop/src-tauri/Cargo.toml
npm run build:boopi
```

The local app is `src-tauri/target/release/bundle/macos/Boopi.app`. It is not
notarized for distribution. Native tests use a unique test pasteboard and never
overwrite the user's general clipboard. See VERIFICATION.md for observed native
acceptance versus automated coverage and remaining checks.
