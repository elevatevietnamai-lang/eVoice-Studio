# Promo video (Electron)

**Promo video** (`/promo`, under Dubbing in the menu) cuts short clips and stills
into one MP4 with transitions, a music bed, optional narration and a logo. It
runs on the CPU with the bundled ffmpeg, on macOS, Windows and Linux, in the
desktop app and in the browser UI alike.

## Using it

1. **Add clips or images.** Each file becomes a shot. Set its length, where a
   clip starts, how it fills the frame (fill and crop, or the whole picture over
   a blurred copy), and for stills a slow zoom in or out.
2. **Pick transitions.** Each shot after the first has a transition in: cut,
   fade, flash (fade through white), dip to black, slide, push, wipe, zoom,
   circle or blur, with its length. A transition is held to at most 45 % of the
   shorter of the two shots it joins.
3. **Choose the format and look.** 9:16 vertical (1080×1920), 1:1 square
   (1080×1080) or 16:9 wide (1920×1080), at 30 or 60 fps. A colour look (warm,
   cool, vivid, black & white) is applied to every shot so clips from different
   sources match.
4. **Add music and narration.** Music loops if it is shorter than the video,
   fades in and out, and is mixed under the narration. **Cut on the beat**
   detects the music's tempo, starts the music on a beat and moves each cut
   onto the nearest beat; the shot lengths in the list update to the values
   used.
5. **Add a logo.** A PNG with transparency works best. It can sit in a corner
   or the middle of the top or bottom edge as a watermark (left off during the
   ending) and close the video on a
   coloured background for the chosen number of seconds.
6. **Render video**, then **Save video**.

Limits: 40 shots, 0.5–60 s per shot, 5 minutes in total, 10 s of logo ending,
4 GB per uploaded file, 12 animated titles.

## Timeline and preview

Once there are shots, a timeline and a live preview sit above the shot list
(desktop app and browser UI alike). The timeline is another view of the same
shots and titles: edits show in the lists below and the other way round.

- **Tracks:** shots (overlapping where a transition joins them), animated
  titles (stacked when they overlap, red when the list would warn about one),
  the music waveform, and the logo ending. Beat lines run across all tracks.
- **Edit by dragging:** the right edge of a shot sets its length (up to what
  the clip has left), the left edge of a video trims where the clip starts,
  dragging the shot reorders it, and dragging a title moves it; a title
  dropped on a shot rides on that shot. Edges snap to beats, cuts and the
  playhead (the magnet button turns beat snapping off).
- **Keys** (with the timeline focused): Space plays, **S** splits the shot at
  the playhead, Delete removes the selected shot or title, arrow keys nudge it
  (Shift for whole seconds), Ctrl+Z and Ctrl+Shift+Z undo and redo any change
  to the draft. Ctrl+wheel zooms; click or drag the ruler to move the playhead.
- **Split** gives a cut that continues the same clip; it is refused where it
  would shorten a transition and move later cuts.
- **Cut on the beat:** with it on, the timeline shows each cut where the render
  puts it (the same snapping, `GET /promo/beats/{media_id}` gives the grid),
  so the rendered video matches what you see; a shot nudged with the arrows
  moves a whole beat.
- **Preview** plays the shots, titles, watermark, logo ending, music and
  narration at the playhead. Looks, still zooms, the blurred background behind
  "whole picture" and the shape of each transition (all shown as fades) are
  approximate; the rendered video is exact. Clip sound is left out, as in the
  render.

Not in this timeline: a second video track (B-roll), keyframes, speed changes,
moving or trimming the music, and clip sound.

## Animated titles (desktop app only)

The **Animated titles** section lays an animated layer over the video, from a
chosen second, in the video's format. Pick a template, fill in its fields and
colours, and watch the live preview (it loops, on a checkerboard where the
layer is transparent):

| Template | Shows | Fonts |
|---|---|---|
| Keyword | A bold uppercase word with a handwritten line over its lower edge ("QUY TRÌNH / thi công"), on one line when it stays readable | Inter, Dancing Script |
| Glowing title | A title rising in with a pulsing glow, and a second line | Inter |
| Handwriting | A title written left to right with an underline drawn under it | Dancing Script, Inter |
| Search bar | A search box that types the text letter by letter | Inter |
| Contact card | A name, a second line and up to three rows (phone, address, website) | Oswald, Inter |
| Logo reveal | The logo from the **Logo** section, with an optional brand name and line | Oswald, Inter |

All fonts cover Vietnamese. Long text is set smaller, so every field at its
80-character limit still fits a 9:16, 1:1 or 16:9 frame, and a second line
never outgrows its title. The logo reveal and the logo ending both show the
logo, so place the reveal before the ending. Titles are rendered on your
computer; the browser UI and Docker say they need the desktop app.

**Position** places the layer in a 3×3 grid inside safe margins (a bottom
position can meet a bottom watermark). **Show with** ties it to a shot: its
time then counts from that shot's start, it moves with the shot when you
reorder, and with **Cut on the beat** it stays on its shot when the cuts move.
**From the video start** uses a time from the beginning instead. The list
warns when an overlay's shot was removed, when it starts after the video ends,
and when two overlays are on screen together for more than the half-second
fade-out.

The first time, **Turn on animated titles** shows the download size and asks
before fetching Chrome Headless Shell (about 271 MB, one pinned build from
Google's Chrome for Testing storage) into the app's data folder
(`promo-browser`). Nothing is downloaded until you confirm, and the rest of the
page works without it. Chrome for Testing has builds for macOS (Apple Silicon
and Intel), Windows x64 (also used on Windows on Arm) and Linux x64 and arm64;
elsewhere the section says it is unavailable.

Each title becomes a transparent WebM stored like an uploaded file, listed under
**Overlays** with its start time. A title needs the backend on this computer,
since the render uses the backend's ffmpeg.

### How animated titles are rendered

- Electron main writes a small project (`index.html`, `fonts.css`, the fonts
  that template names and, for the logo reveal, the logo) from
  `electron/src/main/promo-templates.ts`. Fonts come from `backend/assets`
  (Oswald and Dancing Script live in `backend/assets/promo-fonts`, apart from
  the subtitle-burning fonts). Text is NFC-normalized and HTML-escaped, the
  search bar types by grapheme so Vietnamese marks stay on their letters, and
  colours must be `#rrggbb`. The logo is fetched from promo media over loopback
  by its id (20 MB at most); the renderer never passes a path or URL. Templates
  use CSS animation only (GSAP's licence does not fit AGPL).
- The preview is the same page with fonts and logo inlined, shown in a
  sandboxed `srcdoc` frame without scripts in the app window, so it needs no
  download.
- A utility process (`promo-render-worker.ts`) renders it with HyperFrames
  (`@hyperframes/producer`, pinned) to VP9 WebM with alpha, using the app's
  Chrome Headless Shell and the backend's ffmpeg. Its `HOME` and caches point
  at a temporary folder, so nothing cached elsewhere on the machine is used.
- **No network.** The render process blocks every socket, name lookup and
  `fetch` that is not loopback (`promo-network-guard.ts`), and a render that
  tried one is discarded. HyperFrames would otherwise fetch Google Fonts for a
  font without a local `@font-face`. Chrome runs outside that guard, so the
  worker starts it with a proxy that refuses everything but loopback, a name
  resolver that answers only `localhost` and WebRTC limited to that proxy; a
  render where Chrome did not start with those flags fails. Every template
  also carries its fonts and contains no remote URL; a test checks both.
- Main uploads the WebM to `POST /promo/media`; the page sends it in
  `overlays` with its start time and, when tied to a shot, the shot's index.

## Custom HTML scenes (desktop app only)

The **Custom HTML scenes** section lets you write a scene in HTML, CSS and
JavaScript and use it as an animated layer (**Add as overlay**, a transparent
WebM like the animated titles) or as a full-frame shot of its own
(**Add as shot**, an MP4 as long as the scene; where the scene paints nothing
the shot is black). Scenes run in the video's format, 1 to 60 seconds long.
A scene shot rendered for another format is flagged in the shot list, since
filling the frame would crop most of it; render it again for the new format.

Built-in scenes open in your language and are edited as a copy:

| Scene | Shows | Use |
|---|---|---|
| Simple title | A title and a second line rising in | Overlay |
| Lower third | A name plate with a role under it, wiped in beside an accent bar | Overlay |
| Countdown | A caption and the digits 5 to 1, one per fifth of the scene, over a bar that drains | Overlay |
| Price and offer | A product name, the old price struck through, the new price and a badge | Overlay |
| Ticker | A band at the bottom with a tag and text that scrolls in a seamless loop | Overlay |
| Call to action | A pulsing button with an arrow and a line under it | Overlay |
| Intro | The logo, a brand name, an accent bar and a tagline on a painted background, fading out at the end | Shot |
| Outro | The logo, a call to action and a contact pill, with a bar that fills over the scene | Shot |
| Text slide | A heading and up to three points appearing one by one (empty points are hidden) | Shot |
| Letter drop | The title's letters drop and turn into place one after another (Anime.js) | Overlay |
| Lottie sticker | A looping star sticker with a tag on it, in a corner (dotLottie) | Overlay |
| Logo spring | The logo springs in with a ring, then the brand name and tagline rise (Motion) | Shot |
| 3D card | A card with the title turns in 3D over a field of dots (three.js; needs WebGL, see below) | Shot |

Overlays fade out over their last 0.4 s; empty text fields are hidden. The
full-frame scenes take the brand logo from the **Logo** section when it is
a PNG, JPEG or WebP image.

- **Parameters** are the scene's fields: text, a colour or an image (the brand
  logo or one of the scene's files). Write a parameter's key in double braces
  in the HTML or CSS to insert its value; text is HTML-escaped, and in CSS only
  colours and images are inserted. JavaScript reads `scene.params`,
  `scene.width`, `scene.height` and `scene.duration`.
- **Motion.** CSS animations, the Web Animations API,
  `scene.onFrame(time => …)` and the bundled motion libraries below are
  frame-exact in the video (HyperFrames seeks them on every frame). Animation
  driven by `setTimeout`, `setInterval` or `requestAnimationFrame` may
  stutter, and the editor says so. `scene.ready(promise)` makes the first frame
  wait for something that loads, such as a font or a Lottie file.
- **Files** are images, fonts and Lottie animations (`.json`, `.lottie`) the
  scene carries (16 at most, 4 MB each, 8 MB per scene), referenced as
  `assets/` plus the file name. SVG files are cleaned with SVGO whenever a
  scene is opened, imported or saved: scripts, event handlers,
  `<foreignObject>` and links that leave the file are removed. Fonts: Inter,
  Oswald and Dancing Script are bundled; any other family needs its file and an
  `@font-face` rule, or the editor flags it.
- **Save** keeps the scene on this computer (in the app's data folder,
  `promo-scenes`) to use again; **Import** reads a `.html` or `.zip` scene and
  **Export** writes one: `.html` when the scene has no files, else a `.zip`
  with `index.html` and an `assets/` folder. A zip may also hold `style.css`,
  `script.js` and `scene.json` (name, length, parameters).
- The live preview needs no download. Rendering needs Chrome Headless Shell,
  which you turn on in the **Animated titles** section; this section never
  downloads it.

### Motion libraries in scenes

A scene's JavaScript can import four libraries that ship with the app. They are
embedded in the scene page itself (as `data:` modules in an import map), so the
preview and the render load the same code and nothing is fetched:

| Import | Library | Tips |
|---|---|---|
| `import { animate, spring, stagger } from "evoice:motion"` | Motion 14 | Times in seconds; springs work too |
| `import { animate, createTimeline, stagger } from "evoice:anime"` | Anime.js 4 | Times in milliseconds |
| `import { DotLottie } from "evoice:lottie"` | dotLottie web | `new DotLottie({ canvas, data, loop })`, or `src: "assets/name.lottie"` |
| `import * as THREE from "evoice:three"` | three.js | 3D; render inside `scene.onFrame` |

Every animation these libraries create is made paused and moved to the scene
time on each frame (Motion through its `time`, Anime.js through `seek`, a Lottie
through `setFrame`), so it matches the preview frame for frame. Create
animations once when the scene starts and place them in time with `delay`,
counted from the start of the scene. Other `evoice:` names are refused.

3D scenes need WebGL. The render draws on SwiftShader, Chrome's software
renderer, the same way on Windows, macOS and Linux; before a 3D scene renders,
the app checks that Chrome Headless Shell can draw with it on this computer. If
it cannot, that render stops and 3D is turned off until the app restarts: the
section says so, the **3D card** built-in can no longer be picked, and the
render buttons stay off for any scene that imports `evoice:three`. Every other
scene keeps working. The behaviour is the same on every OS. 3D renders are
slower than 2D ones.

### Still images

The **Still images** section makes a PNG for a video thumbnail (1280×720), a
story poster (1080×1920) or a square post (1080×1080) from a title (up to 80
characters), a subtitle (140), a badge (24), three colours and the promo's logo
when it is a PNG, JPEG or WebP. Satori lays it out with the bundled Inter and
Oswald fonts and resvg draws it, in the app itself: no Chrome, no download and
no network. The PNG is saved with your promo media; the section shows it with a
download link. It needs this computer's own backend, not a remote one.

### Writing a scene with AI

**Write with AI** drafts a scene from a sentence or two you type, using the
LLM provider you set up in **Settings → LLM Providers** (an online service
with your own key, a local server such as Ollama or LM Studio, or a local CLI
agent). There is no default provider and nothing new to download.

- Before you can send anything, the panel names the provider your description
  goes to and whether it runs on this computer. Without a ready provider, or
  with the LLM set to Off (`OMNIVOICE_LLM_BACKEND=off` included), it says why
  and offers no send button.
- The request carries the provider it showed you. If the active provider
  changed in between, the backend refuses (`409`) and the panel shows the new
  one; it never falls back to another provider.
- Only the description, the chosen shape (overlay or full-frame shot) and the
  app's language are sent (`POST /promo/scene-writer`); the description and the
  answer are not logged.
- The answer is untrusted code. The backend keeps only a scene's fields
  (at most 256 KB of code, 12 parameters, image parameters left empty for you
  to pick), and it arrives as an unsaved draft that runs only in the sandboxed
  preview below, with the same checks as an imported scene: a remote URL or
  `@import` blocks the preview and the render. Nothing is saved or rendered
  until you do it.
- With a CLI agent, the app's existing agent runner is used: tools and file
  access are turned off and it runs in a temporary folder.

### How scenes are kept offline and contained

A scene, and above all an imported or AI-written one, is treated as untrusted:

- Main checks every scene (`promo-scenes.ts`): code at most 256 KB per part, at
  most 12 parameters, colours `#rrggbb`, images only a promo media id or one of
  the scene's own files, file names letters, digits, `.`, `_` and `-` with an
  image or font extension.
- Imports are read through `promo-zip.ts` on Node's zlib: at most 12 MB per
  file and 22 entries, sizes capped before and during inflation (a zip bomb
  stops at the cap), and ZIP64, encryption, symbolic links, `..`, absolute
  paths, drive letters, backslashes and names that collide are refused. Entry
  names never become paths: files are kept inside the scene's JSON, and
  nothing outside the layout above is read.
- The page that runs a scene starts with a Content Security Policy allowing no
  network, no frames, no forms, no base URL and no file access; fonts and
  images are inlined as data URIs. Scene text comes after that policy, so it
  can only add restrictions. Remote URLs, `@import` and fonts that are not
  bundled are flagged before a preview or render.
- **Preview.** Main serves the page on its own `promo-scene:` scheme with that
  policy as a header, and the app shows it in an
  `<iframe sandbox="allow-scripts">`: scripts run with no origin, so they
  cannot reach the app, the bridge, popups, forms or the top window. The app's
  own policy lets frames load from that scheme alone (besides the existing
  Google Forms frames), main refuses any navigation that would take a preview
  frame elsewhere, and WebRTC UDP is turned off for that window. The frame runs
  in its own process; a scene that stops answering (a script stuck in a loop)
  is removed after three seconds with a note.
- **Render.** The same page goes through the guarded worker above (Chrome
  offline flags, Node network guard), with a time limit of two minutes plus
  half a second per frame.
- Checked on Windows with a hostile scene that tried `fetch` to the LAN, to
  another loopback port and to the backend, an image, a WebSocket, a beacon, a
  popup, a form, a `<meta refresh>`, `location` and `top.location` changes and
  a WebRTC STUN request: listeners on the LAN address and loopback received
  nothing in the desktop preview (the navigations ended on a blocked page). A
  render of the same requests with the worker's Chrome flags and page policy
  reached nothing either, while the same render without them reached all of
  the listeners.

## How it works

- `POST /promo/media` stores an uploaded file under
  `outputs/promo_media/<random id>.<ext>`. Only video, image (`.png`, `.jpg`,
  `.webp`, `.bmp`) and audio extensions are accepted, and ffprobe must be able
  to read the file. Render requests refer to files by that id, never by path.
- `POST /promo/render` builds one ffmpeg command
  (`backend/services/promo_video.py`). Every shot is scaled to the output
  size, given the output frame rate, pixel format and timebase, then joined
  with `xfade` (or `concat` for a cut). The video length is the sum of the shot
  lengths minus each transition, plus the logo ending.
- `overlays` in the render request lay transparent layers over the video
  from a start time, counted from the video start or, when `shot` is given,
  from that shot's start after beat snapping: a WebM (VP9 with alpha, decoded with libvpx so the alpha
  survives), a MOV (ProRes 4444) or a still image, fitted inside the frame and
  centred, above the shots and below the watermark. Animated titles rendered
  on the desktop arrive this way.
- Beat detection is plain numpy (spectral-flux onsets and their
  autocorrelation); no audio-analysis package is installed.
- The finished file is `outputs/promo_<id>.mp4`, served at `/audio/<name>`.

The page keeps its draft in `localStorage` (`voicestudio.promo.v1`); uploaded
files stay in `outputs/promo_media` until you delete them from the data folder.
When the draft names a file that is gone (another data folder, or one you
deleted), that shot, title, music, narration or logo shows **File missing** and
Render is blocked until you add it again or press **Remove missing files**.
