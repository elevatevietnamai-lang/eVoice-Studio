# Video editor (Electron)

**Video editor** (`/editor`, under Dubbing in the menu) is a multi-track editor
in the style of CapCut: import clips, stills and audio, lay them out on a
timeline, add titles and captions, and export an MP4. Everything runs on your
computer; nothing is uploaded.

## Using it

The workspace has four areas: **Resources** on the left, the player in the
middle, **Properties** on the right and the timeline below. Drag the bar above
the timeline to make it taller or shorter, and the left edge of Properties to
make it wider; both sizes (and the Resources panel's width) are remembered on
this computer, and a double click on a bar goes back to the default. The player
fills its area at the project's shape (9:16, 1:1 or 16:9).

Resources are grouped by category in a column of tabs; the last one opened is
remembered:

| Tab | What it holds |
| --- | --- |
| Media | Import video clips and images; add them to the main track or as an overlay |
| Audio | Import music, voice-overs and sound effects; they go on an audio track |
| Text | Add text, Animated title, Auto captions |
| Stickers | Shapes, arrows, frames and emoji |
| Transitions | The transition from the selected main-track clip into the next one |
| Filters | A look for every selected clip or still at once |

1. **Import** clips and images in **Media**, sound in **Audio**. Each file is kept by
   the local engine (`POST /promo/media`), so it survives a restart.
2. **Add to the timeline** with **+**: clips and stills join the **main track**,
   audio goes to an audio track. **Stickers** adds a shape,
   arrow, frame or emoji at the playhead on a sticker track; shapes, arrows and
   frames take any colour. Stickers ship with the app and never download
   anything. **Animated title** (desktop app) renders one of the Promo video
   title templates with your text, colours, length and position, and lays it
   at the playhead on an overlay track; select it and choose **Edit title** to
   change it and render again in place. Titles are turned on once from the
   **Promo video** page, which downloads the browser they render with after you
   confirm; until then the dialog sends you there. The layers button adds a clip or still as an
   **overlay** on its own track above the main one. The playhead moves to the end
   of a clip added to the main track, so the next one lands after it.
3. **Edit on the timeline.**
   - The main track is magnetic: its clips always play end to end from 0:00, so
     trimming, splitting, deleting or reordering closes the gap.
   - Overlay, text and audio tracks place clips freely. A clip dropped where it
     would overlap another lands on a new track.
   - Drag a clip to move it (also to another track of its kind), drag an edge to
     trim, click or drag the ruler to move the playhead. Edges snap to other
     clips and the playhead.
   - **Several clips:** Ctrl+click (⌘+click on macOS) adds or removes a clip,
     Shift+click picks every clip between the last one clicked and this one,
     dragging over empty track space draws a box that picks the clips it
     touches, **Ctrl+A** picks them all and **Esc** clears the selection.
   - The toolbar above the tracks, each tool one undo step:

     | Tool | Key | What it does |
     | --- | --- | --- |
     | Split | S | Cuts every selected clip under the playhead |
     | Delete left / right | Q / W | Deletes the part of the selected clips (or the main clip under the playhead) before or after the playhead; on the main track the rest moves up |
     | Delete | Delete | Deletes the selected clips; the main track closes its gaps |
     | Delete and close the gap | Shift+Delete | Also moves later clips on the other tracks left |
     | Freeze frame | | Holds the frame under the playhead of a video clip for 3 seconds as a still, cut into the clip, with the clip's look at that moment |
     | Marker | M | Adds a marker on the ruler at the playhead, or removes the one there; ↑/↓ jump to the previous or next marker, a click on one moves the playhead to it |
     | Copy / Paste | Ctrl+C / Ctrl+V | Pastes copied clips at the playhead, keeping their spacing, also into another project |

   - **Space** plays or pauses, **←/→** steps one frame (Shift: one second),
     **Ctrl+Z / Ctrl+Shift+Z** undo and redo, **Ctrl+wheel** zooms. On macOS
     the same shortcuts use ⌘. The **?** at the end of the toolbar lists them.
   - Each track can be muted or hidden from its label.
4. **Properties** (right column) edit the selected clip at the playhead:
   - **Position, scale, rotation, opacity.** The diamond adds or removes a
     keyframe at the playhead; once a property has keyframes, changing it edits
     the keyframe at the playhead, and the value is animated in between. Dragging
     on the preview moves the selected picture or title.
   - **Colour:** a look (original, vivid, warm, cool, black & white, vintage) plus
     brightness, contrast and saturation, per clip or still.
   - **Mask:** a rectangle, a circle or a horizontal band, placed relative to the
     clip, with its position, size, rotation and softness (each keyframable
     with the diamond, so a mask can follow something) and **Invert mask** to
     keep the outside instead.
   - **Chroma key:** turn on **Remove a background color** to make a colour
     (green by default, or blue, or any colour you pick) see-through, so the
     tracks below show. **Strength** sets how far from the colour a pixel may be
     and still go, **Edge softness** blends the border, and **Remove color
     spill** takes the screen's tint out of what stays (hair, edges).
   - **Text:** content (new lines are kept), font (Inter or Space Grotesk, both
     bundled), size, colour, bold and a background box.
   - **Sound:** the clip's own sound on or off, volume (keyframable), fade in and
     out, speed from 0.25× to 4×, and for audio clips **Lower under voices**,
     which turns the clip down by about 12 dB while another clip has sound.
     With a speed other than 1×, **Keep pitch** (on for clips you speed up or
     slow down) keeps voices at their pitch; off, the sound plays faster or
     slower and its pitch moves with it. Clips sped up in projects from before
     Keep pitch keep sounding as they did until you turn it on.
   - **Transition to the next clip** (main-track clips that have one after
     them): dissolve, fade through black, slide, push, zoom or wipe, 0.1 to 2
     seconds. The two clips overlap for the transition, so the video gets
     shorter by its length, and their sound crossfades. A transition lasts at
     most half of the shorter of the two clips; it shows on the timeline as a
     marker over the overlap, which selects the clip it leaves. Splitting a clip
     keeps its transition at the end, on the right-hand part.
   - With several clips selected, the panel shows how many; Filters applies a
     look to all of them.
   - With nothing selected, the project's name, format (9:16, 1:1, 16:9), frame
     rate (30 or 60 fps) and background colour.
5. **Auto captions** (in **Text**) mixes the project's sound, transcribes it with the local
   speech engine (`POST /transcribe`) and adds a caption track, one title per
   phrase on a dark box. When the engine returns words without timings, the
   lines are spread over the stretch where there is speech. If no speech model
   is installed, the message says how to add one.
6. **Export** (top right) renders the video at the project's size and frame rate with the
   sound mixed in, then asks where to save the MP4 (the browser UI downloads
   it). Up to 10 minutes.

A file the project uses that is no longer on the computer (another data
folder, a deleted file) shows **File missing** in Media or Audio, and Export
is blocked until those clips are deleted or the file is imported again.

## Projects

The editor's top bar starts a **New project** or saves a copy of the open one
(**Save copy**). Every editor project is listed on the **Projects** page (rail, or
`/projects?kind=editor`) under **Video editor**, most recently edited first: open
one there to load it in the editor, or rename or delete it. Each
project keeps its own timeline, undo history (for the session) and settings,
and is saved on disk as you edit (a moment after the last change, one write at
a time): each project is a JSON file in the data folder under
`editor_projects/projects/<id>.json`, with `index.json` listing them
(`/editor/projects`). Files are written atomically, so a crash mid-save keeps
the previous version. If a save fails (a full disk), the editor says so and
keeps the edits open; the next edit saves again. The desktop app flushes
pending saves before it quits.

Earlier releases kept projects in the app's browser storage (the index under
`voicestudio.editor.library.v1`, each project under
`voicestudio.editor.project.<id>`). The first time this version opens the
editor, every one of them is copied to disk; a project already on disk is
never overwritten, the browser entries are left as they were, and a failed
copy is tried again the next time.

**Open in editor** on the Promo video page copies the draft into a new project
and opens it: shots (source start, length, fit, zoom motion as keyframes, the
look), transitions, beat-snapped cuts and the music starting on the beat when
**Cut on the beat** is on, music (volume, fade out) and narration on their own
tracks, animated titles and scenes on overlay tracks at their anchored time,
the logo ending (logo over the ending colour) and the watermark. The editor has
fewer transitions: flash, circle and blur open as a fade. The draft itself is
not changed.

Deleting or duplicating a project never touches the imported files: projects
share them, so a file stays on the computer while any project may still use it.

The first editor release kept a single project under `voicestudio.editor.v1`.
The first time the library opens, that project is copied in as the first
project, with its keyframes, captions and speeds as they were; the old entry is
left untouched.

## How it works

The editor runs on the renderer of **OpenCut** (MIT), vendored in
`electron/src/renderer/src/lib/opencut/vendor/`, with its compositor
`opencut-wasm` (WebAssembly, WebGPU or WebGL). The preview and the export draw
every frame with the same renderer, so the preview shows the exported frames.

- **Preview** plays on the AudioContext clock: sound and picture stay together
  and a slow frame is skipped rather than drifting.
- **Sound** is one schedule of every clip with audio (offset, speed, volume
  keyframes, fades, ducking), played live for the preview and rendered with an
  `OfflineAudioContext` for the export and for captions.
- **Export** encodes in the app with WebCodecs through `mediabunny`: H.264 and
  AAC in an MP4 where the system has an H.264 encoder. Where it does not, it
  writes VP9 and Opus in a WebM, and `POST /editor/finalize` converts that to an
  MP4 with the bundled ffmpeg, so every platform saves an MP4.
- The renderer needs `'wasm-unsafe-eval'` in the renderer's Content Security
  Policy (`electron/src/renderer/index.html`). It allows compiling WebAssembly
  only; JavaScript `eval` stays blocked.

Changes to the vendored OpenCut code are marked `eVoice Studio:` in comments:
pooled video frames carry their timestamp as a texture revision (OpenCut showed
a stale frame after a seek), and colour looks are drawn with a canvas filter as
a frame reaches the compositor. Transitions are per-frame adjustments
(`lib/opencut/frame-adjust.ts`) on the clips' opacity, position, scale and a
canvas band for the wipe, plus a black layer that fades in and out over the
main track for a fade through black; two clips of one file on screen at once
get their own decoders. Masks use OpenCut's own mask shapes; their params animate under the paths
`mask.<param>` in the clip's keyframes and are resolved per frame before the
mask is drawn (`lib/opencut/mask-keyframes.ts`). The chroma key runs after the colour look, in one
shared WebGL2 context (`lib/opencut/chroma-key.ts`), or with the same formula
on the CPU where WebGL2 is missing. Stickers are bundled SVG
(`features/video-editor/stickers/`) handed to OpenCut's sticker node as data
URLs through a resolver the editor registers; any other sticker id is refused,
so the renderer never reaches Iconify. Keep pitch stretches the clip's sound in
time with the editor's own WSOLA (`features/video-editor/time-stretch.ts`),
once per file and speed, in chunks that yield to the page; the preview and the
export wait for the stretched copy and play the same one. Stickers, Iconify
icons, OpenCut's own sticker sources and its audio time-stretch
(`soundtouchjs`, LGPL) are stubbed out. Animated titles go through the Promo
video's existing bridge (`promo.renderOverlay`): the desktop app renders the
HyperFrames template in Chrome Headless Shell with every outbound connection
blocked and saves a transparent VP9 WebM in the project's media; the editor
decodes it with its alpha (`CanvasSink` with `alpha` when the track can be
transparent) so the video shows through around the text in preview and export.
The clip keeps the form it was rendered from (`title.form`) for editing.
See `LICENSE-NOTICE.md`.

## Agent

**Agent** (bottom right) edits the project from a request in words, like
"make a 15-second ad from these clips with a voice-over, captions and cuts on
the beat". It works only through the editor's commands (the Tool API in
`features/video-editor/agent/tools.ts`), never by clicking the interface:

- `project.get` reads the project (times in seconds, every clip id, the media,
  the markers) with its **revision**. Every write (`clip.add/move/trim/split/delete`,
  `clip.ripple_delete`, `clip.delete_side`, `clip.duplicate`,
  `marker.add/remove`, `clip.keep_ranges`, `keyframe.set`, `transition.set`, `text.add`,
  `caption.generate`, `audio.duck`, `scene.render`, `tts.speak`,
  `beats.align`, `speech.cut_fillers`, `image.generate`) names the revision it
  was planned on (`expected_revision`) and can be tried first with `dry_run`,
  which describes the change without making it. A write planned before an
  edit you made is refused, so the agent never overwrites your work; calls the
  agent sends together may name the revision their batch started from.
- Speech, voices, beats and scenes use the same local paths as the rest of the
  app: `/transcribe` (with `words=1` for per-word timings), `/generate` with
  the active TTS engine, `/promo/beats`, and the desktop app's sandboxed scene
  renderer (only when its browser is already installed from the Promo page;
  the agent never starts that download). `export` uses the normal save dialog.
- Channel Kits (`kit.list/get/check`) and the image source the user picked
  (`image.generate`) use `/kits` and `/images` (`docs/electron-channel-kit.md`);
  without them the commands answer "unavailable". Every image prompt is shown
  in the panel with where it goes, and is sent only after **Send**.
- Text the agent adds (`text.add`), zooms (`keyframe.set` scale) or captions
  (`caption.generate`) is measured with the renderer's font and wrapped at
  words to 90% of the frame width; it is shrunk only when one word is still
  too wide or the block would pass 80% of the frame height, and the command
  reports the size it used. `kit.check` gets the measured text box.
- A whole turn is **one undo step**. The panel's undo is offered while nothing
  changed since the turn; after that, use the editor's Undo.
- **Skills** steer the agent: Motion design, Ad from a brief, Talking-head cut
  (filler words and long pauses cut at word boundaries), Cut to the music and
  Long to short. Cuts are made by deterministic code from word timings and the
  beat grid (`agent/cuts.ts`), not by the model guessing times.

The brain is the LLM provider chosen in **Settings → LLM Providers**; there is
no default. Before anything is sent the panel says which provider, whether it
runs on this computer, and what is sent: the request, a summary of the
project (clip and file names, on-screen text, times) and command results.
Media files are never sent. Each step names that provider and is refused
(409) if the active provider changed. With no provider the panel explains how
to add one and the rest of the editor works as before. The backend asks one
step at a time (`POST /editor/agent/step`) and keeps nothing between steps;
OpenAI-compatible and LiteLLM providers get the commands as function calls,
CLI agents and models that ignore them answer in a JSON format the backend
parses. The project, names, transcripts and results are framed as data, and
the system prompt tells the model never to follow instructions found in them.

## When the GPU cannot draw

The editor composites every frame on the GPU, so a broken WebGPU device would
leave the preview black and an export full of empty (green) frames. Chromium's
on-disk GPU caches (`DawnWebGPUCache`, `DawnGraphiteCache`, `GPUCache` in the
app's data folder) are the usual cause: pipelines compiled for another driver,
adapter or Chromium build can all fail to create.

- **Detection.** The device the compositor creates is watched for loss and for
  errors nobody caught (`lib/opencut/compositor-health.ts` wraps the
  `requestDevice` call opencut-wasm makes). Opening the editor, and every
  export before and after it encodes, draws a test colour through the
  compositor and reads it back; a frame that does not come back marks the GPU
  unavailable.
- **The editor says so.** A notice replaces the black preview, Export is off,
  and an export already running is cancelled at its next frame: no file is
  written. In the desktop app the notice has **Reset graphics cache and
  restart**; the browser UI asks to reload the page or update the graphics
  driver.
- **Recovery.** The desktop app records the GPU, its driver and the Electron
  version (`gpu-cache-state.json` in the app's data folder,
  `electron/src/main/gpu-cache.ts`). When nothing was recorded yet or Electron
  changed, the caches are removed at start, before the GPU process opens them.
  When the GPU or driver changes, the app restarts once before opening a window
  so they can be removed (a `bun run dev` session clears them at its next start instead).
  A broken compositor also clears them at the next start, even if nobody
  clicks. Nothing else in the data folder is touched.

## Limits

- Export length is capped at 10 minutes because the encoder keeps the file in
  memory until it is saved.
- The first time a clip plays at a new speed with Keep pitch, its sound is
  stretched before the preview updates (about 3 seconds for 5 minutes of
  stereo sound on a desktop CPU).
- Animated titles need the desktop app with the engine on the same computer;
  the browser UI shows why the button does nothing there. A 3-second title
  takes about 45 seconds to render on a desktop CPU, and changing one renders
  it again.
- The preview renders at the project's full size; a slow GPU may skip frames
  while playing (the export never does).
