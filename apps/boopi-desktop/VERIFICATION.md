# Native Boopi verification — 2026-09-14

Scope: Tauri/Rust pocket storage with native AppKit interaction. Existing item
IDs and storage remain in place. No history collection, Accessibility capture,
LLM or cloud service is added.

## Automated checks passed

- TypeScript and Cargo checks.
- 11 frontend tests for the retained browser prototype; these do not test AppKit.
- 36 native checks: panel placement for positive/negative display coordinates,
  stationary anchor inputs, interrupted spring reversal, legacy setting defaults,
  native text/link/file/PNG/JPEG pasteboard representations, missing-file clipboard
  preservation, invalid-image fallback, real hotkey registration conflict and rollback.
  Tests use a unique test pasteboard, not the general clipboard.
- 2 Rust storage tests: durable independent copies, duplicate names, text/link
  persistence, input limits, failed-save cleanup and traversal rejection.
- macOS release app build, repository production build (53 pages), and site link
  verification (57 pages, 813 links).
- Existing Astro server on port 4321 reused; `/lab/` responds 200 and contains
  Boopi. Existing Vite prototype on port 4175 responds 200.

## Native observations and user confirmation

Machine: macOS 26.5.2, Apple Silicon, Swift 6.3.2 SDK.

- Built native app launches, renders the existing atlas, and shows its application
  menu and native settings/search panels.
- Existing saved image remains listed after restart.
- Settings reject duplicate shortcuts; restoring the valid combination saves.
- Belly accessibility activation retrieves the existing image, stretches the
  character, and a repeated activation retracts it. This does not establish
  physical double-click gesture correctness.
- Native glass menu unfolds around the nose. Primary-window captures show a
  stable foot during retrieval and retraction; no quantitative 1-point acceptance
  across physical display corners has been performed.
- The user explicitly confirmed that physical Control–Option–Command–R triggers
  retrieval/retraction. Other physical shortcut combinations remain unverified.
- Removed an accessibility-tree regression: placing controls from auxiliary
  windows under the pet window caused native UI queries to time out. Each panel
  now owns its own accessibility hierarchy, and queries respond again.

## Failed or inconclusive attempts

Tool-generated hotkeys sent to Finder did not reach the Carbon callback. Changing
its event target did not change that result, so the speculative target change
was reverted. The user's successful physical hotkey check distinguishes this
from a confirmed application hotkey failure. Temporary instrumentation is removed.

Automated Finder paste attempts did not establish the intended image result:
foreground/Quick Look state changed and unrelated clipboard contents remained.
Duplicate-item prompts were stopped without choosing replacement. No cross-app
paste success is claimed. The user did not observe the subsequent drag/paste
check, so that check remains open.

## Acceptance still required

- Actual text, URL, PNG/JPEG and ordinary-file drops from named source apps;
  save feedback, failures and restart retrieval for each.
- Finder file paste, image paste into a document/chat draft, native file drag to
  Finder and an attachment target, and cancel-then-retry drag behavior.
- Inactive first hover/click/double-click/drop, focus retention, transparent-area
  passthrough and physical movement threshold versus double-click.
- Four physical screen corners, different scales and multiple displays with
  measured anchor deviation <= 1 logical point; rapid gesture reversals.
- All six custom actions end to end, invalid-target reselection, all hotkeys after
  restart, older macOS material fallback, and accessibility display preferences.
- Escape is handled when Boopi receives keyboard events. Dismissal while another
  application keeps keyboard focus has not been established.

The local app is not notarized for distribution. Build/test success is separate
from the remaining native acceptance above. Files are limited to 256 MB and text
to 2 MB; folders/symlinks are rejected. Clipboard image decode is capped at 40 MP.

## User acceptance and visual follow-up — 2026-09-14

The user reported that checklist items 1–6 passed on the preceding build:
inactive hover/click/belly retrieval, menu interactions, text/URL/PNG/JPEG/file
intake, quick retrieval, native drag-out (including cancellation and retained
collection), and gesture separation/foot stability. These are user-reported
native acceptance results, not automated observations. The reported body seams
and off-centre menu dismissal remain exceptions addressed by this follow-up.
Items 7–10 (full shortcuts/settings, custom actions, display edges and failures)
remain open for the user's checklist; automated boundary checks above still apply.

Follow-up changes: body-seam visibility setting defaults off; single-pass resting
character rendering and overlapped extended slices; clear glass for menu buttons;
menu travel bounds contain the nose; complete button contents scale about that
same anchor and fade before converging. New visual feel remains for user review.
Native checks now include seam-setting migration and persistence (38 checks).

Additional follow-up: icon/title layout is explicitly centered inside each button
(vertical primary buttons; centered icon/text groups in auxiliary buttons).
File preview reduced from 160×74 to 124×60 logical points, with a 32-point icon.
Copy/status toast now chooses the character's left or right side, away from its
head. These latest visual adjustments still require user review.
