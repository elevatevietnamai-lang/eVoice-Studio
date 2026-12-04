# VoiceStudio — License Notice

## Abbreviation

AGPL-3.0-only

## Notice

Copyright 2024-present Palash Debnath and VoiceStudio contributors.

VoiceStudio is **free and open-source software, licensed under the GNU
Affero General Public License, Version 3 (AGPL-3.0)**. You are free to use,
copy, modify, and redistribute it. That **includes commercial and internal
business use** of the application itself. Model weights, tokenizers, and other
third-party assets retain their own terms; this application license does not
grant or summarize rights under those separate terms.

Because this is the **Affero** GPL, one additional obligation applies: if you
modify VoiceStudio and make that modified version available to others over
a network, you must also offer those users the complete corresponding source
code of your modified version under these same AGPL-3.0 terms. See the full
text in [`LICENSE`](LICENSE).

Commercial use under the AGPL-3.0 is free. What is paid is a **commercial
license** for organizations that want to embed VoiceStudio in a closed-source or
proprietary product or service without the AGPL-3.0 copyleft obligations, and
the VoiceStudio Pro features. See the plans at <https://voicestudio.sh/pro>; for
other inquiries contact `hi@voicestudio.sh`.

Contributors license their contributions to Yupcha Softwares Private Limited,
the company that maintains VoiceStudio, under the
[Contributor License Agreement](.github/CLA-1.0.md). While a contribution is
in the public repository, it stays available there under the AGPL-3.0 or
another OSI-approved licence (CLA section 4).

(This Notice is a plain-language summary; the binding terms are the full GNU
AGPL-3.0 text in [`LICENSE`](LICENSE).)

### Scope

These terms cover the VoiceStudio application — the Electron desktop and web
app (`electron/`), its native desktop helper (`native/`), the FastAPI backend
(`backend/`), and supporting build / packaging files (`scripts/`, `deploy/`,
`.github/`). Electron components adapted from T3 Code keep their MIT notice in
`electron/T3CODE-LICENSE.txt`.

The bundled `omnivoice/` Python package — the underlying TTS model by Han Zhu —
is **separately licensed under Apache License 2.0** by its upstream authors and
is not relicensed here. Apache License 2.0 is compatible with, and may be
combined under, the GNU AGPL-3.0. See `pyproject.toml`.

Downloaded model weights are not relicensed by VoiceStudio. The default
`k2-fsa/OmniVoice` model card identifies its code as Apache-2.0 and pretrained
weights as CC-BY-NC. Its `audio_tokenizer/LICENSE` contains separate Boson
Higgs Audio 2 and Meta Llama community terms. A commercial license for
VoiceStudio-owned code does not replace any of those terms.

The maintained About panel displays selected model credits and required literal
Higgs Audio and Llama attribution text. See [model credit sources](docs/model-credits.md)
for evidence and remaining gaps. These visible credits do not establish complete
notice compliance or permission for a particular use.

The [model licence records](backend/config/model_licenses.json) distinguish
inspected non-commercial terms from unreviewed upstream metadata. A false
commercial-use flag includes unresolved review; it is not a claim that every
listed model forbids commercial use. No commercial clearance is asserted by
the initial inventory.

The Model Manager's versioned notices distinguish commercial model use,
commercial output use, redistribution and voice/recording consent. An unknown
assessment is not permission and is not a finding that all uses are prohibited.
Evidence for one revision or conversion does not automatically cover another.

The optional [reviewed-file workflow](docs/licensing/model-review-workflow.md)
records a local acknowledgement of the displayed notice and exact evidence.
It does not accept agreements with a provider, grant provider access, grant
commercial rights, verify voice consent or add a waiver. It does not alter
rights granted by the application's AGPL licence. Existing engine settings and
ordinary download/first-use paths remain separate and unchanged; no production
model currently has the complete evidence needed for this reviewed workflow.

Third-party dependencies retain their own licenses. See `bun.lock`, `uv.lock`,
and `native/desktop-bridge/Cargo.lock` for the resolved set.

The font used for burned-in subtitles, `backend/assets/fonts/InterVariable.ttf`
(Inter, by The Inter Project Authors), is licensed under the SIL Open Font
License 1.1; its text ships beside it as `backend/assets/fonts/OFL.txt`.

The animated promo templates also use two unmodified fonts from `google/fonts`
at commit `c30b221beb0c1da59d563feb91ec8656a1fa972a`, each licensed under the
SIL Open Font License 1.1 with its licence text beside it in
`backend/assets/promo-fonts/`:

| File | Font | Copyright | SHA-256 |
|---|---|---|---|
| `Oswald-Variable.ttf` (`ofl/oswald/Oswald[wght].ttf`) | Oswald | The Oswald Project Authors | `5b38c246e255a12f5712d640d56bcced0472466fc68983d2d0410ec0457c2817` |
| `DancingScript-Variable.ttf` (`ofl/dancingscript/DancingScript[wght].ttf`) | Dancing Script | The Dancing Script Project Authors, Reserved Font Name "Dancing Script" | `21808625578fe8d8cd10cb684be546dca077b27cd03a53a2f1ec11dc743c924c` |

Animated promo titles are rendered with HyperFrames (`@hyperframes/producer`
and its `@hyperframes/*` packages, by HeyGen, Apache License 2.0), which pulls
in `sharp` (Apache License 2.0) and its prebuilt libvips binaries
(`@img/sharp-*`, LGPL-3.0-or-later, shipped as separate dynamically linked
libraries). Chrome Headless Shell is not shipped with the app: it is downloaded
from Google's Chrome for Testing storage only when the user turns animated
titles on, under Google's own terms. Templates use CSS and Web Animations only,
never GSAP.

Custom promo scenes can import motion libraries that ship inside the app and
are embedded into the scene page itself, never fetched: Motion (`motion`
14.6.0, Copyright (c) 2024 Motion B.V., MIT License), Anime.js (`animejs` 4.5.0,
Copyright (c) 2025 Julian Garnier, MIT License), dotLottie web
(`@lottiefiles/dotlottie-web` 0.82.1 with its bundled `dotlottie-player.wasm`
renderer built on ThorVG, Copyright (c) 2023 LottieFiles.com, MIT License) and three.js
(`three` 0.187.0, Copyright (c) 2010-2026 three.js authors, MIT License). Motion
also animates the app's own interface. Each is used unmodified, except that
dotLottie's default CDN addresses for its renderer are replaced with
`about:blank` when the page is built. SVG files in scenes are cleaned with SVGO
(`svgo` 4.1.0, MIT License). SVGO in turn uses `css-select`, `css-what`,
`domhandler`, `domelementtype`, `domutils`, `entities` and `nth-check` (Copyright (c)
Felix Böhm, BSD 2-Clause License, text below), `source-map-js` (Copyright (c)
2009-2011 Mozilla Foundation and contributors, BSD 3-Clause License),
`css-tree`, `csso`, `commander` and `dom-serializer` (MIT License), `boolbase`
and `picocolors` (ISC License), `sax` (Blue Oak Model License 1.0.0) and
`mdn-data` (CC0 1.0). Still images (thumbnails and posters) are laid out
with Satori (`satori` 0.63.2, by Vercel, Mozilla Public License 2.0, used
unmodified as a library; its source is at github.com/vercel/satori) and drawn
to PNG with resvg (`@resvg/resvg-wasm` 2.6.2, Mozilla Public License 2.0, used
unmodified; its source is at github.com/thx/resvg-js). Satori in turn uses
`@shuding/opentype.js`, `harfbuzzjs`, `linebreak`, `fflate`,
`css-to-react-native` and `yoga-layout`, all MIT License. The Lottie sticker in
the built-in scenes is drawn for eVoice Studio.

The BSD 2-Clause License of the Felix Böhm packages above:

> Copyright (c) Felix Böhm. All rights reserved.
>
> Redistribution and use in source and binary forms, with or without
> modification, are permitted provided that the following conditions are met:
> Redistributions of source code must retain the above copyright notice, this
> list of conditions and the following disclaimer. Redistributions in binary
> form must reproduce the above copyright notice, this list of conditions and
> the following disclaimer in the documentation and/or other materials
> provided with the distribution.
>
> THIS IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND ANY
> EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
> WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
> DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
> FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
> DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
> SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
> CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
> OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
> OF THIS, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

The Video editor's renderer is adapted from OpenCut classic
(`opencut-app/opencut-classic` at commit `cf5e79e`, Copyright 2025-2026 OpenCut,
MIT License). The vendored sources live in
`electron/src/renderer/src/lib/opencut/vendor/` with the MIT licence text beside
them; eVoice Studio changes there are marked in comments (texture revisions for
pooled video frames, colour looks), and the parts that reach the network or
non-MIT code are replaced by stubs (stickers, Iconify icons, and audio
time-stretch through `soundtouchjs`, which is LGPL-2.1 and not shipped). The
compositor is the unmodified `opencut-wasm` 0.2.10 package (MIT). Video is
encoded and decoded with `mediabunny` 1.29.1 (Mozilla Public License 2.0, used
unmodified as a library; its source is at github.com/Vanilagy/mediabunny), and
colours are parsed with `culori` (MIT) and events with `eventemitter3` (MIT).

The video editor's Keep pitch uses its own WSOLA time-stretch, not
`soundtouchjs`. Its emoji stickers are 20 Fluent Emoji (flat style), Copyright
(c) Microsoft Corporation, MIT License, taken from the
`@iconify-json/fluent-emoji-flat` 1.2.6 package and bundled in
`electron/src/renderer/src/features/video-editor/stickers/fluent-emoji.ts` with
the licence text beside it; its shape, arrow and frame stickers are drawn for
eVoice Studio.

The locked PyAV 15.1.0 wheels bundle FFmpeg and x264/x265 libraries. PyAV's source
licence alone does not describe those binaries' terms. The
[wheel audit](docs/licensing/pyav-15.1.0-audit.md) records their hashes, build flags,
upstream licence-label patch, and unresolved redistribution requirements.

### Reference

The full canonical text of the GNU Affero General Public License, Version 3 is
reproduced verbatim in [`LICENSE`](LICENSE). The authoritative copy lives at
<https://www.gnu.org/licenses/agpl-3.0.txt>.

> **Why this notice is a separate file:** `LICENSE` must contain the verbatim
> AGPL-3.0 text and nothing else, so GitHub's license detection (and the
> corporate license scanners that gate adoption) can identify it as
> `AGPL-3.0-only` rather than falling back to "Other" / `NOASSERTION`.

