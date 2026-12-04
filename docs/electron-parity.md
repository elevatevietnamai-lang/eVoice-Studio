# Electron and Tauri behavior parity

> **Historical context:** this page was written while the Electron and Tauri apps
> coexisted. Mentions of Tauri helpers, pages, tests and regression results describe
> that migration period; the Tauri shell has since been removed and the shared code
> now lives in `electron/src/shared/`. Existing Tauri installs: see the
> [migration guide](electron-migration.md).

This inventory tracks user-visible behavior. A row is **implemented** when Electron exposes the
same task and backend contract. Platform-specific performance may differ. A native row stays
**verification pending** until its real macOS, Windows, and Linux smoke gates pass.

| Area | Electron state | Evidence | Remaining gate |
|---|---|---|---|
| First run and managed backend | Implemented | `docs/electron-runtime.md`, installed Debian/AppImage consent smokes, and fully uncached packaged Windows and Ubuntu 26.04 install-to-paused-first-sound runs | Full packaged uncached install-to-first-sound on macOS |
| Backend crash recovery | Implemented | crash/health smokes plus packaged Windows deliberate quit during deferred startup | Signed-package OS matrix |
| Voice cloning and saved profiles | Implemented | live Faster-Whisper uploaded-reference transcription plus atomic audio/transcript/portrait profile save, clone demo and profile image tests | Real engine smoke on each accelerator family |
| Voice design | Implemented | `docs/electron-voice-design.md`, design and persona smoke tests | Real model generation matrix |
| Stories and Audiobook | Implemented | `docs/electron-longform.md`, a real two-profile Stories cast/render/playback, real chaptered M4B render/playback, longform smokes, and packaged Linux native Save As | Native export smoke on macOS |
| Dubbing and batch dubbing | Implemented | `docs/electron-dubbing.md`, `docs/electron-batch.md`, live public URL/caption ingest, a 15-minute 195-segment Windows project, real interactive/batch model-backed exports, opt-in live-as-you-edit CAST playback, the shared bounded Agent Fit loop, and packaged timing-budgeted translation through Codex, Claude Code and OpenCode while Pi retains contract coverage and ordinary providers remain available | Repeat the long-media run on native macOS/Linux |
| Promo video | Implemented | `docs/electron-promo.md`, timeline edits (trim, split, reorder, move title, undo) by mouse and keys in the Windows browser UI with renders matching the beat-snapped timeline, real-ffmpeg route render (mixed sizes and rates, still, logo, music, narration), and a Windows web-UI render of four real clips with beat sync, watermark and logo ending; animated titles: Chrome Headless Shell download, guarded utility-process render and composite in the Windows desktop app, unpackaged and as a packaged `dist:dir` build, with no outbound connection and no Chrome left running after a cancel; custom HTML scenes: sandboxed preview, save, overlay and full-frame shot renders in the Windows desktop app with a hostile scene reaching no listener; Write with AI against a loopback OpenAI-compatible stub in the Windows desktop app (draft loads, a reply with a remote URL is blocked); built-in lower third, countdown, price, ticker and call-to-action overlays rendered there; scene motion runtime (Motion, Anime.js, dotLottie, three.js bundled as `data:` modules): real HyperFrames renders matching the `hf-seek` preview at the first, middle and last frame for each library and the four built-ins, the WebGL probe drawing on SwiftShader in Chrome Headless Shell on Windows, and Satori still images unit-tested | Packaged desktop render on macOS and Linux; animated titles from the Windows installer and on macOS and Linux; motion-runtime parity and the WebGL probe on macOS and Linux |
| Video editor | Implemented | `docs/electron-video-editor.md`, timeline edit unit tests on OpenCut's real time math, preview-versus-export pixel match and a texture-revision regression test, Windows desktop dev runs of import, place, move, trim, split, keyframe, undo, playback, colour looks (preview and export), auto captions and MP4 export with sound; the Windows browser UI previewing, flagging a missing file and exporting through the Export button, with music marked Lower under voices measured 12 dB down under speech in the exported file; the WebM-to-MP4 route test; and the renderer previewing and playing in a packaged `dist:dir` build and the installed Windows app | Packaged export and playback on macOS and Linux; the WebM fallback on a system without an H.264 encoder |
| Video editor projects, transitions, chroma key, masks, Keep pitch, stickers and animated titles | Implemented | project library unit tests (first-release project moved in unchanged, duplicate, delete, a refused save) and the Windows browser UI moving an old project in, creating, duplicating, deleting and reopening projects; transition unit tests (overlap, clamping, split, crossfade) and preview-versus-export pixel probes of every transition mid-way, a transition between the halves of one split clip included; chroma key unit tests, a green-screen overlay probed in preview and export, and the WebGL2 key checked against the CPU formula on soft-edge pixels; mask unit tests (shapes, keyframes resolved per frame, split) and preview-versus-export probes of a moving feathered circle, inverted and as a band; WSOLA unit tests (pitch and level kept from 0.5× to 4×, chunk seams) and the exported sound of a 440 Hz clip at 2× measured at 440 Hz with Keep pitch and 880 Hz without; sticker unit tests (every sticker a well-formed SVG with no link out, recolouring, placement) and a recoloured shape and an emoji probed in preview and export, animated title unit tests (the form sent over the Promo bridge, a missing browser sending you to the Promo page with no download started, editing in place) and a real title rendered and edited in the Windows desktop app, its transparent WebM laid over a clip and probed in preview and export, with every stage above probed again inside the Windows desktop app | Packaged runs and macOS and Linux; animated title templates other than the glowing title rendered for real |
| Channel Kit and image sources | Implemented | `docs/electron-channel-kit.md`, Kit storage, asset content checks and `.evkit` round-trip and traversal/fake-file refusal unit tests, brand-check tests with a planted mistake per rule, guideline-to-draft tests (provider gate, guideline kept as data, local image palette), image-source tests with fake Codex and Antigravity CLIs, stubbed ComfyUI and image API (Off makes no call or lookup, source change refused, another Codex thread's image never taken, cancel); in the Windows browser UI a Kit edited and saved, an `.evkit` exported and imported with new ids, and a real Codex CLI 0.169 image made from a Kit prompt in `-s read-only`; Antigravity 1.5.18 made an image in `--mode plan --sandbox` | Packaged desktop runs and macOS and Linux; ComfyUI and an OpenAI-style API against real servers; the full Codex and Antigravity runs inside the app after the read-only and plan-mode switch |
| Video editor projects on disk, Open in editor from Promo, and the editing agent | Implemented | Store and route tests (atomic saves, ids kept in the folder, import never overwrites), migration unit tests (library, first-release project, retry after a failed import), save-queue tests; Promo conversion tests (length matches the Promo render, beat snap, tracks); Tool API and agent-loop unit tests (revision checks, dry runs, one undo step, batched writes), deterministic cut tests (filler words, keep ranges, beat alignment), Kit and image-source commands against fakes; backend agent tests (no provider, provider changed, native and text tool calls, data framing); Windows browser UI: disk project opened, agent turn run with a local Ollama model adding clips | A full agent-built ad exported to MP4; a 10-minute export; Channel Kit and image-source routes against the merged backend; Electron desktop, macOS and Linux |
| Profiles and Gallery | Implemented | `docs/electron-gallery.md`, gallery and persona round-trip smokes, explicit no-key five-result portrait search, packaged Ubuntu native persona export/inspection, plus live Community outage/retry/favorite/preview/Designer handoff | None |
| Transcription and dictation | Implemented | `docs/electron-transcriptions.md`, transcription and native dictation smoke tests, plus trusted-origin audio-only Chromium permission regressions | Native hotkey/input permission matrix |
| Projects and Tools | Implemented | `docs/electron-projects.md`, `docs/electron-tools.md`, project and tool smoke tests, plus real Windows Faster-Whisper/OmniVoice conversion and Vidstack playback | Native reveal/export matrix |
| Model catalogue and engine selection | Implemented | model-library component tests, recommendations smoke, live install/cancel/delete/unload verification, current in-process/isolated Faster-Whisper selection and restoration, and repeatable app-managed audio.cpp v0.7.4 Sortformer inference/cancellation on Windows Vulkan | Native install matrix across model families and desktop OSes |
| Settings, logs, API reference and support | Implemented | settings smoke tests, responsive live runtime/hardware identity, 640 px layout smoke, packaged Linux 150% DPR/no-overflow visual smoke and `docs/electron-logs.md` | Native visual capture on macOS |
| Updates, notifications, app/tray/taskbar branding | Implemented; published-update verification pending | updater IPC lifecycle/authorization regression, platform-specific feed names, bounded channel-aware release history, byte/SHA-512 release contract, release-matrix validation of each unpacked Electron app, branded Windows NSIS/app icon, launched AppImage and installed Debian package with shared brand assets/native helper | First signed Stable update and installed-shell visual check on macOS/Linux |
| Watch folders and global capture | Verification pending | Windows native watch lifecycle/global shortcut/insertion plus Linux AppImage Wayland tray/watch and clipboard-fallback smokes | macOS permissions, Linux portal global shortcut and physical microphone matrix |
| T3-inspired shell, themes, scale and keyboard navigation | Implemented | shared resizable secondary panes, sidebar, locale-layout, workspace-shell and all-route accessibility smoke tests, including 640–1920 px secondary-pane geometry, 38 routes at 1440/640 px, packaged Linux 150% DPR and main-process empty-renderer recovery with a localized asset-independent fallback | Native screen-reader pass on macOS/Linux and high-DPI pass on macOS |
| In-app agent repair dock | Electron extension | `docs/electron-repair.md`, native smoke, packaged Codex/Claude/OpenCode acceptance on Windows, and packaged Linux host-shim rejection | Pi acceptance when installed; native macOS/Linux CLI matrix |

Latest local verification (2026-09-14): the final unpacked Windows build launched against its
managed runtime and reported backend 0.5.2 healthy on an RTX 4090. Its responsive System Preflight
resolved the live CPU, GPU/VRAM, Python runtime, compute device, selected engines and storage paths.
OmniVoice was resident on CUDA,
all required setup models were ready, seven saved profiles loaded, and Parakeet TDT v3 was installed
and active for dictation. A saved 17-second clone reference also completed a live Parakeet
transcription in 0.66 seconds with the expected text. Focused model/runtime/profile/transcription coverage passed 41 renderer
checks plus 150 backend checks with `HF_HUB_OFFLINE=1` and an empty Hugging Face cache. The shared
secondary-sidebar smoke also passed every workspace from 640 to 1920 px.
The complete Electron component suite passes 462 checks across 119 files; first-run browser
acceptance additionally covers partial preflight recovery, recommended-model disclosure and the
compact Settings layout, while all 38 routes fit at 1440 and 640 px and 37 routes pass the DOM
accessibility audit at both widths.
The refreshed packaged backend also reported the resident `k2-fsa/OmniVoice` checkpoint with a
non-empty UTC load timestamp, `cuda:0` execution and 1937.2 MB allocated VRAM, closing the anonymous
ready-state gap across renderer refreshes.
The current production renderer additionally switched the live ASR backend out and back without
losing its selected model, completed a real Faster-Whisper upload through timed segments, export,
Clone handoff and cleanup, and round-tripped a generated take into a disposable saved profile.
Its live route sweep remained free of renderer warnings, exceptions and API failures after
updater, dictation, QR, locale loading, translation-file and local-agent discovery rejection paths
were contained at their initiating UI boundaries.
During the migration, an inventory guard mapped every Tauri page, every static Electron route and
every model family to its maintained capability or responsive-layout evidence; it was retired with
the Tauri shell.
An isolated clean Ubuntu 26.04 workspace also completed the Electron typecheck and production
package, then passed the unpacked Linux artifact contract with its x64 app, bundled `uv`, branded
resources and native dictation helper present.

The inventory records behavior and verification only. It does not reopen layouts or mechanics that
already satisfy their task. New parity work should update the relevant row and add the narrowest
regression evidence that proves it.

Electron also consumes the backend's `/ws/events` invalidation stream for profiles, generation and
dub history, projects, exports and model state. Local development waits for backend health before
opening the proxied socket; packaged and authenticated remote connections use the main-owned,
path-bound WebSocket URL and reconnect without exposing credentials.

`bun run smoke:live-routes` from `electron/` exercises all 37 concrete route views through the
running hash router and real backend. It fails on an error boundary, missing heading, uncaught
exception, console error or warning, failed load or HTTP error response. The 2026-09-13 live run passed every
route with no failures.

`bun run smoke:account-live` from `electron/` (after `bun run build`; under `xvfb-run` on Linux)
checks VoiceStudio Cloud sign-in against the dev realm. It confirms that account features start off,
that the top-right corner shows Sign in with the notifications bell to its right, and that sign-in
hands the browser a PKCE authorize URL with a `127.0.0.1` redirect, which Keycloak accepts with its
login form. It also confirms that switching account features off stops sign-in and closes the
loopback listener at once. Finishing sign-in needs a dev test account, so that part stays manual.

## Settings navigation

Studio is the default palette for both Light and Dark on a fresh install. Selecting a palette under either appearance applies it immediately and saves it for later switches, including System mode changes. Existing saved palette choices remain unchanged.

The main workspace sidebar stays visible on Settings routes, including while the backend is starting or unavailable. Settings keeps its own section list beside it, with a Settings heading instead of a duplicate brand header. Narrow windows use the same compact-rail behavior as other secondary-pane workspaces.

## Navigation order

The expanded sidebar is a slim 216px column: workspace navigation sits immediately below the header, and the status bar and Settings entry stay at the bottom. On macOS the window's traffic lights get their own row above the brand; in full screen the brand moves into that corner. The status area is a slim speed/quality slider (a tier icon, the tier name and an icon-only Auto toggle); hovering or clicking the label, or changing the slider, opens a popover with the model for each engine, the hardware fit and the Simple/Models/Details view switch.

Saved voices and Recent takes live in a context sidebar beside the navigation on Home and Clone (and as a Saved voices tab in the Design pane), so the navigation never carries a library. Any section that brings its own pane keeps navigation as the icon rail below, as in VS Code, Slack and Linear, so the window does not show two wide sidebars. The rail's gauge button opens the same speed/quality popover.

In the compact rail, each group icon (Voice, Stories, Dubbing, More) names itself in a tooltip on hover and opens a menu on click. Menu items show icon, name and description. Keyboard users press Enter or Arrow Right/Down to open it, then Arrow Left or Escape to return to the trigger. Choosing a destination closes the menu and opens that page with its control panel expanded.

## Navigation rail

The navigation is always the icon rail on every platform and window width; there is no expanded sidebar and no Keep sidebar expanded preference. Rail groups open their menu in the panel column, and each page's control panel stays open beside the rail.
