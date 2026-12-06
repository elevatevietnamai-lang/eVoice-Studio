---
version: alpha
name: eVoice Studio
description: |
  eVoice Studio is a local-first desktop app for voice cloning, voice design, video dubbing,
  dictation and music, used by creators and small studios who work for hours in one window.
  The interface follows the Elevate brand: monochrome, dark first, flat surfaces, quiet motion.
  Three things must always hold: text and controls are graphite on off-white or white on near-black;
  the only saturated colours are functional status colours; nothing glows, blurs or glosses.
source:
  kind: codebase
  files:
    - electron/src/renderer/src/styles/t3-theme.css
    - electron/src/renderer/src/styles/globals.css
    - electron/src/renderer/src/components/ui/
    - electron/src/renderer/src/components/motion/index.tsx
    - electron/src/renderer/src/components/ui/morph-icon.tsx
    - electron/src/renderer/src/lib/themes/
  brand: eVoice-brand/brand-guideline.md (Elevate brand kit, snapshot)
  extractedAt: 2026-10-31
  tokensMeasured: false   # read from source and the generated mobile tokens, not from a running page
colors:
  # Elevate core palette (t3-theme.css --brand-*). Components use the semantic roles below.
  black: "#030305"
  graphite: "#15191b"
  white: "#f6f6f6"
  off-white: "#f8f8f6"
  silver: "#a1a3a6"
  steel: "#575b5f"
  light:
    bg: "#f8f8f6"
    surface: "#ffffff"          # card, popover
    surface-2: "#f0f0ee"        # secondary, muted, sidebar
    surface-3: "#ebebe8"        # accent (hover, selected)
    ink: "#15191b"
    muted: "#575b5f"
    primary: "#15191b"
    primary-ink: "#f6f6f6"
    border: "rgb(21 25 27 / 12%)"
    border-strong: "rgb(21 25 27 / 20%)"   # inputs
    focus: "#15191b"
  dark:
    bg: "#030305"
    surface: "#0d0e10"
    surface-2: "#15171a"
    surface-3: "#191b1f"
    ink: "#f6f6f6"
    muted: "#a1a3a6"
    primary: "#f6f6f6"
    primary-ink: "#15191b"
    border: "rgb(246 246 246 / 12%)"
    border-strong: "rgb(246 246 246 / 20%)"
    focus: "#f6f6f6"
  functional:               # deliberate exception to monochrome, see section 2
    error: { light: "#c10007", dark: "#ff6467" }
    warning: { light: "#bb4d00", dark: "#ffb900" }
    update-dark: "#51a2ff"
typography:
  ui: "Inter Variable"
  display: "Space Grotesk Variable"
  subsets: [latin, latin-ext, vietnamese]
  fallback: "-apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif"
  mono: "ui-monospace, 'SF Mono', Menlo, Consolas, monospace"
  steps:
    ui: { size: "0.875rem", lineHeight: "1.25rem" }
    label: { size: "0.8125rem", lineHeight: "1.25rem" }
    caption: { size: "0.75rem", lineHeight: "1rem" }
    editor: { size: "1rem", lineHeight: "1.75rem" }
  heading: { family: display, appliesTo: "h1, h2, h3, .font-heading" }
rounded:
  # Elevate token scale (elevate-brand-kit styles/globals.css): sm 8, md 12, lg 20.
  control: "8px"            # --control-radius, buttons, inputs (Elevate --radius-sm)
  card: "12px"              # --card-radius, cards, panels, menus (Elevate --radius-md)
  surface: "20px"           # --surface-radius, dialogs and the in-app browser dialog (Elevate --radius-lg)
  base: "8px"               # --radius; sm 4px, lg 8px. rounded-md (6 px) is off the Elevate scale and not used
spacing:
  workspace-gap: "1rem"
  workspace-inset: "1.5rem"
  titlebar-height: "52px"
  footer-height: "40px"
shadows: "shadow-xs on the primary button only; no other drop shadows"
gradients: none
elevationStrategy: flat
components:
  button-xs: { height: "24px", icon: "14px" }
  button-sm: { height: "28px", icon: "14px" }
  button-default: { height: "32px", icon: "16px", radius: "{rounded.control}", background: "{colors.light.primary}", textColor: "{colors.light.primary-ink}" }
  button-lg: { height: "36px", icon: "16px" }
  input: { height: "32px", border: "{colors.light.border-strong}", radius: "{rounded.control}" }
  card: { radius: "{rounded.card}", surface: "{colors.light.surface}" }
states:
  hover-primary: { background: "primary at 90%" }
  focus-visible: { ring: "--ring (graphite light, off-white dark) at 50% alpha" }
contrast:                   # WCAG 2.x, computed with the design-md contrast script
  light:
    ink-on-bg: 16.64
    ink-on-surface: 17.70
    muted-on-bg: 6.44
    muted-on-surface: 6.85
    muted-on-surface-2: 6.00
    primary-ink-on-primary: 16.37
    error-on-bg: 6.04
    warning-on-bg: 4.73
  dark:
    ink-on-bg: 19.07
    ink-on-surface: 17.87
    muted-on-bg: 8.15
    muted-on-surface: 7.64
    muted-on-surface-2: 7.10
    primary-ink-on-primary: 16.37
    ink-on-surface-3: 15.96
    error-on-bg: 7.13
    warning-on-bg: 11.96
    update-on-bg: 7.81
  failures: []
  guard: "electron/src/renderer/src/lib/themes/brand-contrast.test.ts fails below 4.5:1 for text roles and 3:1 for focus"
motion:
  fast: "160 ms"
  base: "240 ms"
  slow: "480 ms"
  easing: "cubic-bezier(0.22, 1, 0.36, 1)"
  hover: "200 ms, --motion-hover, ease-out cubic --ease-settle cubic-bezier(0.33, 1, 0.68, 1)"
  panel: "260 ms, --motion-panel: a page switch fades the content and panel column in from 60% opacity"
  css: "--default-transition-duration var(--motion-hover) and --default-transition-timing-function var(--ease-settle) set in globals.css @theme; components/motion/tokens.test.ts keeps CSS and JS equal and blocks one-off duration-150/160"
  js: "components/motion: MotionProvider (reducedMotion=user), FadeIn (4 px drift), Stagger (40 ms)"
  icons: "components/ui/morph-icon.tsx, spring snappy, reducedMotion user, stroke 1.75"
  reducedMotion: "globals.css cuts CSS animation and transition to 0.01 ms; MotionConfig reducedMotion=user covers motion; MorphIcon reducedMotion=user"
themes:
  default: "Elevate (this file)"
  selectable: [studio, signal, canopy, current, hearth, orchid, heritage]
  note: "Studio Classic ('studio') is the previous zinc and blue default. Named palettes override the default through html[data-theme-id]."
coverage:
  applied: [tokens, fonts, ui-components, component-roles, workspace-menu, header, window-controls, scrollbars, motion-provider, morph-icons-on-every-state-toggle, brand-mark, home-layout]
  notApplied: [setup-and-music-layouts, voice-dub-design-layouts]
---

# Design System: eVoice Studio

## 1. Visual Theme & Atmosphere

Dark Editorial Minimalism with restrained accents, taken from the Elevate brand and adapted to a dense tool. Dark is the primary expression, light is the content-first one. The app should feel precise and calm, not like a neon AI product.

Key characteristics:
- Monochrome UI: ink on bg, one neutral ladder of three surfaces (`surface`, `surface-2`, `surface-3`).
- Primary action is graphite (light) or off-white (dark), never a hue.
- Flat: surfaces separate by background step and a 12% border, not by shadow or blur.
- Headings in Space Grotesk, everything else in Inter.
- Motion is short (160 to 480 ms) and always reducible.
- Status is the only place colour appears (section 2).

## 2. Color Palette & Roles

| Role | Light | Dark | Use |
|---|---|---|---|
| bg | `#f8f8f6` | `#030305` | App canvas |
| surface | `#ffffff` | `#0d0e10` | Cards, popovers, dialogs |
| surface-2 | `#f0f0ee` | `#15171a` | Secondary, muted fills, sidebar |
| surface-3 | `#ebebe8` | `#191b1f` | Hover and selected rows |
| ink | `#15191b` | `#f6f6f6` | Body text, icons |
| muted | `#575b5f` | `#a1a3a6` | Secondary text, placeholders |
| primary / primary-ink | `#15191b` / `#f6f6f6` | `#f6f6f6` / `#15191b` | Main button, selected controls |
| border | 12% graphite | 12% white | Hairlines |
| border-strong | 20% graphite | 20% white | Input outlines |
| focus | `#15191b` | `#f6f6f6` | Focus ring base (50% alpha) |

Rules:
- Components use semantic tokens (`bg-background`, `text-muted-foreground`, `border-border`), never `--brand-*` and never hex.
- Never fade `text-muted-foreground` with an opacity suffix (`/55`): it falls below 4.5:1. Muted is the lowest text level; hover and selected text step up to `text-foreground`. `no-faded-muted-text.test.ts` enforces this.
- **Functional colours are an intentional exception, except success.** Error, warning, info and the dark-mode update colour keep a hue (`#c10007`/`#ff6467`, `#bb4d00`/`#ffb900`) because a tool needs a problem readable at a glance. Success follows the Elevate rule and is monochrome (`--success` is graphite in light, white in dark): a passed check or a ready engine is shown by its icon and text, not by green. Always pair status with text or an icon, never colour alone.
- Brand `text-muted` values `#717478` (dark) and `#8b8e91` (light) are not used: they fall under 4.5:1.
- `silver` on off-white fails (2.4:1); do not put `--brand-silver` on a light surface.
- Contrast is in the front matter and guarded by `brand-contrast.test.ts`.

## 3. Typography Rules

- UI: Inter Variable. Headings (`h1` to `h3`, `.font-heading`): Space Grotesk Variable. Both come from `@fontsource-variable` with `latin`, `latin-ext` and `vietnamese` subsets, self-hosted, so the app works offline.
- Sizes come from theme tokens: `text-ui` 14/20, `text-label` 13/20, `text-caption` 12/16, `text-editor` 16/28.

Display hierarchy (dense desktop: hierarchy comes from face, weight and colour, not from size jumps):

| Level | Element | Face | Size / line | Weight | Colour |
|---|---|---|---|---|---|
| Page title | `h1` in `workspace-titlebar` (hidden with `sr-only` when the panel already names the page) | Space Grotesk | 14 / 20 | 500 | `foreground` |
| Section, card and dialog title | `h2`, `h3`, `CardTitle`, `DialogTitle` | Space Grotesk | 14 / 20 | 500 | `foreground` |
| Field label, row title, tab | `Label`, list rows, `TabsTrigger` | Inter | 13 / 20 (`text-label`) | 500 | `foreground` |
| Body and controls | paragraphs, inputs, buttons, menu items | Inter | 14 / 20 (`text-ui`) | 400 (buttons 500) | `foreground` |
| Secondary | hints, descriptions, metadata | Inter | 13 or 12 | 400 | `muted-foreground` |
| Caption | timestamps, counters, tooltips | Inter | 12 / 16 (`text-caption`) | 400 | `muted-foreground` |
| Long-form editing | script and transcript editors | Inter | 16 / 28 (`text-editor`) | 400 | `foreground` |
| Data and code | logs, hashes, API snippets, timecodes | system mono | 12 | 400 | `muted-foreground` |
| Display (exception) | empty-state heroes and the Pro page only | Space Grotesk | `text-lg` to `text-xl` | 600 | `foreground` |

- Space Grotesk appears only on `h1` to `h3`, `.font-heading`, `CardTitle` and `DialogTitle`. Never on buttons, labels, inputs, numbers, badges or body copy.
- One heading level per surface: a card has one title; a dialog has one title. Step down in weight and colour (500 foreground, then 400 muted) before stepping down in size.
- Use `tabular-nums` wherever digits line up (timecodes, sizes, counters).
- Do not set Space Grotesk on controls or body text. Do not add a third family; mono is only for code and logs.
- Vietnamese stacks diacritics: keep line height at or above the token values and avoid all-caps for long labels. Minimums: 1.3 for truncated or clamped text (lower cuts the marks off), 1.35 for wrapped text, 1.15 for display headings; only single-glyph boxes (prices, icon buttons, initials) may sit at 1. `styles/line-height.test.ts` enforces this.
- CJK and other scripts fall back to the system stack.

## 4. Component Stylings

- **Button** (`components/ui/button.tsx`): heights 24 (xs), 28 (sm), 32 (default), 36 (lg); icon buttons are square at the same sizes. Radius 8 px. Primary is flat (no inset highlight), `shadow-xs`, hover at 90%. Variants: default, outline, secondary, ghost, destructive, link. Icons 14 px (xs, sm) or 16 px.
- **Input, Select, Textarea**: 32 px high, 8 px radius (`--control-radius`), `border-input`, fill at 20% of the input token. Focus is the shadcn ring on every primitive: the border turns `--ring` and a 3 px ring at 50% alpha appears, animated with the colour transition (Button, Input, Select, Toggle, ToggleGroup and Tabs alike: `control-motion.test.ts`). Panes never restyle field surfaces from `globals.css` (`globals.test.ts`).
- **Card**: 12 px radius (`--card-radius`), `ring-1`, no shadow.
- **Dialog**: 20 px radius (`--surface-radius`). Menus and the select popup use the card radius.
- **Select list and menu rows**: every Select list drops below its trigger (flipping above when there is no room), 4 px away, at least the trigger's width and kept 8 px inside the window; it never lays the selected item over the trigger (`alignItemWithTrigger` stays off in `components/ui/select.tsx`). The popup has a 4 px inset (`p-1`) and its rows use 8 px corners, concentric with the 12 px popup. A row lights with the flat `bg-accent` on Base UI's `data-highlighted`, which follows both the pointer and the keyboard; never `focus:` or `hover:` fills. Menu rows use `menuItemClass` from `components/menu-popup.ts` (`select-popup.test.tsx` enforces both).
- **Dialog, popover, select menu**: `surface-glass` utility. In the default theme blur is 0 and opacity 100%, so they are solid; named palettes keep the frosted look.
- **Glass mode** (Settings → Appearance) applies to named palettes only: every `[data-glass='true']` rule also requires `[data-theme-id]`, which the default Studio theme never sets. The switch is disabled with a hint while Studio is active. `globals.test.ts` enforces this.
- **Feature stylesheets** follow the same rules as components: radius is the control, card or surface token (corners of 5 px or less, circles and pills aside), no blurred shadows or glows except floating layers (the in-app browser dialog, the narrow inspector sheet), no backdrop blur, no surface gradients, and no lift or scale on hover. Only the Pro page's feature-card illustrations draw with gradients and animate. `no-decorative-css.test.ts` enforces this.
- **Pane headers, footers and sticky bars** are solid (`bg-background`, `bg-sidebar`), never frosted. Backdrop blur stays on layers that float over content: the analytics consent banner, the backend recovery veil and the video controls.
- **Pages without the renderer bundle** (the recovery page in `electron/src/main/blank-window-guard.ts`, and the window background before the first paint) cannot read the tokens, so they copy the dark values literally: `#030305` canvas, `#0d0e10` card with a 12% border and 12 px radius, an off-white 32 px button with 8 px radius, and the white mark as inline SVG with the `EVoiceMark` paths (`blank-window-guard.test.ts` keeps them in sync). The VoiceStudio-era magenta palette and its stand-in glyph must not return in any shipped UI file; `tests/test_voicestudio_branding.py` enforces this.
- **Selected rows** use a flat surface (`--sidebar-row-selected` in sidebars, `bg-accent` elsewhere; a selected card adds `border-foreground/30`). No 2 px accent bar, inset highlight, glow or primary tint; `globals.css` included (`globals.test.ts`).
- **Expanding cards**: every `<details>` opens (280 ms) and closes (240 ms) in one continuous movement run by `lib/details-motion.ts`, a single delegated listener installed in `main.tsx`: height on the card with a symmetric ease-in-out (no curve that starts faster than its average speed), opacity on the body, and the open target is `auto` so content that mounts or loads on open is included. A closing card keeps `open` but carries `data-closing`, and the `open:` / `group-open:` variants and `details[open]` styles treat it as closed, so the chevron and title turn back with the body. A click mid-way reverses from the current height, Enter and Space behave like a click, reduced motion toggles at once, `data-motion="none"` opts a card out, and controls inside a summary keep their own clicks. A card opened or closed from code uses `<ControlledDetails open onOpenChange>`, `useDetailsOpen` or `setDetailsOpen`, never an `open={state}` prop or `.open =`. Do not add a `::details-content` transition: it closes in two steps. Summary chevrons rotate over 160 ms. An open card's title and body are separated by space (12 px), never a rule under the summary.
- **Hover means clickable**: panel sections, cards and static rows get no hover or focus-within effect; only controls and clickable rows do (`globals.test.ts` checks the shared CSS).
- **Chips are buttons**: clickable text controls (filter chips, example chips, insert-token chips, removable language chips, the Auto toggle, the sign-in button) keep the 8 px control corner of the main Button, never a pill. Only square icon controls (play, record, avatar) are circles; static badges stay pills (`control-corners.test.ts` enforces this).
- **Nested corners are concentric**: an inner corner equals the outer corner minus the inset (segmented frames, chip trays, TabsList and ToggleGroup alike: 12 px frame, the card corner; 4 px inset; 8 px items, the control corner, so an item is never squarer than a lone Button beside it). Groups built from Buttons use `segmentedFrameClass` or `chipTrayClass` (`components/segmented.ts`), never their own frame and never bare Buttons in a flex row: a row of Buttons that flip between `secondary` and `ghost` is a choice group and sits in one of the two frames (`segmented.test.ts` fails otherwise). The frame raises its `secondary` (chosen) Button the same way, since a bare `secondary` Button is the frame's own colour.
- **Segmented controls** (Tabs, ToggleGroup filters, the panel header's page and library tabs) share one look: a 12 px `bg-muted` frame with 4 px padding, 8 px items, and the chosen item raised on `bg-background` (`bg-control-fill` in dark). A standalone Toggle shows pressed as flat `bg-accent`. Items never run into each other: a text item whose label does not fit (a long translation in a narrow `grid-cols-N` or `flex-1` row) wraps inside itself and grows taller, never below its size's height, while icon-only items stay square (`segmentedItemFitClass`, `ToggleGroupItem`, `TabsTrigger`; `segmented.test.ts`).
- **No primary tints at call sites**: no translucent `bg-primary/N` or `border-primary/N`. Icons, avatars, step numbers and chips sit on `bg-muted` with `text-foreground` (eVoice brand 5: no coloured icon tiles); callouts use the Card grammar. Only data marks (dub timeline segments, slider fill), the resize handle and a solid primary control's hover keep primary. No native `<select>`: use `SimpleSelect` or the Select primitive. `no-decorative-effects.test.ts` enforces all three, primitives included.
- **Action rows share one height**: every control in one row of actions is the same height, text buttons and icon buttons alike. A list or card row uses `sm` (28 px) text buttons with `icon-sm` icon buttons; a 24 px hover toolbar uses `xs` with `icon-xs`. The preview Play button (`components/audio-preview-button.tsx`) defaults to `icon-xs`, so a 28 px row passes `size="icon-sm"` (Projects, Gallery, Imports, Community, demo presets, the dictation demo). A component that draws its own button takes the row's size as a prop rather than baking one in: `AgentFixButton` is `sm` unless it sits beside full-size buttons (`size="default"` on the backend screen, beside Retry), and a row of `xs` chips beside an `sm` action uses `sm` chips. A dismiss "X" in a row is the row's icon size (`icon-sm` beside `sm`, `icon` beside `default`). The only exception is a page-title control, such as the Clone page's voice picker. `action-row-heights.test.ts` reads every renderer view and fails on a horizontal row whose buttons and button-styled links differ in height; `projects-page.test.tsx` checks a take row.
- **A job's progress lives in the button that started it**: while a job runs, its Generate, Create, Render or Export button (or the Stop or Cancel button that takes its place) shows the percent and, once it can be estimated, the time left (`BusyLabel` with `useEta` from `components/busy-label.tsx`: "Generating… 42% · ~1:20 left"). There is no progress bar under or beside a start button; an `sr-only` `JobProgress` keeps the `progressbar` for screen readers, since a disabled button's label is not announced. The time left is measured from the rate since progress first moved, appears only after 5 % over 5 seconds, counts down between updates and restarts with each stage. Install and download bars, batch rows and chapter lists stay as they are. `progress-in-button.test.ts` checks the start-button pages.
- **The "?" belongs to titles; a button's note is shown under it**: a sentence that explains a titled control (what a setting does, where the audio is made) opens from a `HelpHint` "?" beside that title (`components/help-hint.tsx`; `TitleWithHelp` puts one after a title, `SecondarySidebar`'s `titleAction` beside the panel title) on hover, click, tap or Enter, in a popover, since tooltips only name icon-only controls. What a button or a choice group does (Read subtitles, the inpaint method, Load sample, Format, Generate captions, the transcription mode) is a visible `ControlNote` under it, never a "?" beside the button; a note that depends on the choice follows the selection. A toolbar reference that is not a title's explanation, such as the video editor's keyboard shortcuts, uses its own icon (`HelpHint icon=`), not a "?". The "?" never sits inside a `<label>` or another button: the label gets `htmlFor` instead, so its text still toggles the switch. What stays visible: status and progress lines, errors, warnings about the current state, values that change with the input, and what the user agrees to, such as an engine's download size before Install. A `<details>` panel puts its "?" at the end of the summary row with `DisclosureHelp`, since a summary cannot hold a button; Settings rows and sections take a `help` prop and keep `description` for status. Music Studio, Clone, Dub (with Hardsub, Background music, Cast, Glossary and Paste translation), Longform, the Video editor, Promo video, Transcriptions, Workflows, Tools and Settings follow this (`music-help-hints.test.ts`, `features/help-hints.test.ts`, which also fails on a "?" right after a button, a choice group or a select, or one sized to a button's height).
- **Toolbars** put peer actions in one right-aligned group with one variant (the Script toolbar: Import, Load sample, Clear script, all outline); a file picker is a Button that opens a hidden input, never a label styled as a button.
- **Call sites never re-style primitives** with gradients, white highlight edges, primary glows, hover shadows, hover blur or hover scale. Card-like containers use the Card grammar: `rounded-(--card-radius)`, `border-border`, `bg-card`, no shadow. `no-decorative-effects.test.ts` enforces this.
- **Tabs, Toggle, Switch, Slider, Progress**: filled with `primary`; never a hue.
- **Icons**: `lucide-react` for static icons (stroke 1.75). Every icon that stands for the two states of one control morphs with `MorphIcon` (`components/ui/morph-icon.tsx`, from `morphicons`): play and pause, record and stop, copy and copied, mute, fullscreen, reload and stop, install and installed, theme. Pass Lucide icon data from `lucide` (imported as `NameShape`), not a component. A loading spinner swap and icons that differ by item type stay static. `no-decorative-effects.test.ts` fails on a static swap of a known state pair. No emoji in UI strings or labels (a ✅ draws in the OS emoji font, not the app's icons and colours): an icon is a lucide icon in the component, and the string is text only. `tests/test_no_ui_emoji.py` checks the locale catalogs, the renderer and every shared module it imports.
- **Toasts**: `sonner`, status colours follow section 2.
- **Workspace menu** (`components/app-shell/workspace-menu.tsx`): flat rows, 8 px radius. A group menu's header is the page panel's header it covers: the name alone, in sentence case (no all-caps or letter spacing: Vietnamese diacritics), with no icon; each page row puts its icon in a 28 px tile, then name and description. The rail's navigation never caps its own height. Rest uses `--sidebar-muted-foreground`, hover `--sidebar-row-hover`, current page `--sidebar-row-selected` with `--sidebar-foreground`. Icons are single-colour and static; no per-item hues, glow, blur or hover animation. Groups: Voice, Stories, Dubbing, More (transcribe, calls, tools, integrations), then Projects. A group menu wipes open from the rail over 340 ms (`motionTokens.reveal`, ease-out cubic) with its rows rising 4 px 35 ms apart, and closes in 200 ms; under reduced motion it cross-fades in 160 ms instead. The compact rail opens each group as a menu on click; hover shows the group's name and the pages in it. A test (`nav-style.test.ts`) blocks gradients, blur and hue classes in the menu, sidebar, header and status bar.
- **One navigation registry** (`electron/src/shared/app-menu.ts`): `APP_MENU_PAGES` (every page: name, description, group, shortcut), `APP_MENU_GROUPS` (rail order) and `APP_COMMANDS` (Home, Command palette, Keyboard shortcuts, Full screen, Settings, Support). The rail, its group menus, Home, the native application menu, the command palette and the keyboard-shortcut sheet all read it; `destinations.ts` adds each page's icon keyed by path (`COMMAND_ICONS` for commands), so a page has one name, icon, group and shortcut everywhere. Shortcuts that only the native menu fires (Ctrl+1–9, Ctrl+Shift+H, F1, F11) are listed only where a native menu exists. `app-navigation.test.ts` fails when a route is in no menu (or the `NOT_IN_MENU` allowlist with a reason), and when the palette, the shortcut sheet or the native menu drifts from the registry.
- **Rail** (compact sidebar): the logo at the top is the app icon's own mark, bare, with no tile, 16 px below the window's top edge (below the traffic lights on macOS) and 12 px above the first rail icon: `EVoiceMark tone="ink" crop` draws the full cut cropped to its ink box at 32 px, white on the dark rail and near-black `#030305` on the light one, in a link exactly the mark's size. It is a brand mark, not a control: no hover or pressed fill, only the focus ring. The rail has three parts: the logo at the top, the feature group icons stacked straight under it from the top (never centred in the rail's height), and the foot in two groups split by a short rule: system status (speed/quality, engines), then the app (the application menu on Windows and Linux, then Settings); every rail item is exactly 40 px. It links Home. The rail is always this width: there is no expanded sidebar and no sidebar or panel toggle. Group icons show their name in a tooltip on hover; a click fills the panel column with that group's menu (section name, then icon, name and description per page), laid over the page's panel so the content never reflows. A second click, Escape or choosing a page gives the column back to the page's control panel. The rail lights one item at a time: while a group's menu is open, that group alone; otherwise the current page's group (or Projects, or Settings). The open menu's row for the current page stays lit, since it sits in another column. The control panel is always open; it can be resized by its edge but never folded.
- **Panel column**: the page's control panel (`SecondarySidebar`) renders through a portal into the shell's second column, beside the rail and full height, so its header lines up with the page header. The page is named once: the panel header shows the title alone, with no icon tile (Settings' section list too), or, with a library, its two tabs: the page name and the library name. A library tab holds reference material for the page (Voice Design's saved voices), never projects: every feature's saved projects live on the Projects page, filtered by kind (`/projects?kind=dub|stories|audiobooks|editor|…`), and a feature page keeps at most Save / Save copy for the open work. `WorkspaceHeader` keeps its `h1` for screen readers only while the page's own panel shows the same title (the voice library beside Home does not hide it).
- **Application menu** (`src/main/app-menu.ts`, contract in `src/shared/app-menu.ts`): one native menu for every platform with File, Edit, View, Go, Window and Help. Go lists every rail page in the rail's order (a test fails on drift), with Ctrl/Cmd+1 to 9 for the main features, Ctrl/Cmd+Shift+H for Home and F1 for Support; Settings is Ctrl/Cmd+, and the command palette Ctrl/Cmd+K. macOS shows it in the system menu bar with the standard app menu first. The Windows and Linux window is frameless, so the OS draws no menu bar there: a rail-style icon button (`app-menu-button.tsx`, lucide `Menu`) in the rail's app group, above Settings, opens the same native menu beside the rail (next to the window buttons it read as a fourth one), and main dispatches its shortcuts. Labels come from the renderer catalog (`appMenu.*` and the rail's own page names); pages open over the existing `app:navigate` channel, never new routes.
- **Frame tooltips** (`components/app-shell/shell-tooltip.tsx`): every control in the app frame (rail items, the title-bar corner, search, window buttons) names itself with one `ShellTooltip`: the name, a one-line hint of what it holds (a rail group lists its pages), and its shortcut from the application menu as a `Kbd`. Rail items open it to the right, title-bar items below; it replaces native `title`, so no control shows two labels, and it stays away while the control's own popover is open. The notifications bell is named "Notifications" with its status as the hint. The tooltip is frosted glass (see `tooltip` below): the name in the foreground colour, the hint muted, the shortcut on a faint `Kbd`.
- **Window buttons** (Windows and Linux, `window-controls.tsx`): minimize, maximize or restore, and close are React buttons (46 by 40 px) mounted at the app root, so setup and the backend gate have them too. Hover uses `bg-accent`; close turns `--destructive`. They call `bridge.window`. The cost of drawing them: Windows 11's Snap Layouts flyout (on the native maximize button) is gone; edge dragging and Win+arrow snapping still work.
- **Search field** (`command-search.tsx`): wide panes centre a 26 rem field under the header; narrow ones show a 32 px icon button. It opens the command palette, which drops from the top (`top-16`) with a search row, grouped options, a visible selected row (`--sidebar-row-selected`) and key hints.
- **Scrollbars**: every scroll container gets a 12 px bar with a 6 px rounded thumb, no arrow buttons, thumb at 50% foreground (3:1 at rest), 68% on hover, 85% while dragging.
- **Popovers, selects, tooltips and every dropdown menu** (`menuPopupClass` in `components/menu-popup.ts`, required on each `Menu.Popup`; menus and popovers use the 12 px card radius): fade and scale from 97% over 200 ms in (`--ease-standard`) and 150 ms out, using Base UI `data-starting-style` and `data-ending-style` transitions; they can be interrupted mid-way. Tailwind v4's `scale-*`, `translate-*` and `rotate-*` set the `scale`, `translate` and `rotate` properties, so a transition names those, never `transform` alone (`show-hide.test.ts`). A Select list is at most 20 rem tall, and its trigger's chevron turns over while it is open. A hand-built popup (only where a Base UI primitive cannot express it, such as the token menu anchored at the text caret) stays mounted through its exit with `usePresence` (`hooks/use-presence.ts`) and `presencePopupClass`, so it closes with the same 150 ms fade instead of vanishing; `use-presence.test.tsx` fails on a hand-built `role="menu"` without it.
- **Header**: title on the left; the command-palette button and account corner on the right. No promotional buttons (Get Pro and the GitHub star badge were removed; the Pro page stays under Settings).
- Hover, active and disabled states are inherited from the component files; document a new one here when you add it.
- **Pane roles never freeze states**: a pane that gives Buttons a role colour (ghost controls in a title bar take the toolbar colour and hover; navigation rows their row colour, hover and selected fill) does it from `@layer utilities` with the scope inside `:where()`, so the button's own `hover:` and pressed classes still win and outline or secondary buttons keep their variant. Unlayered CSS never recolours the Button primitive (`globals.test.ts`).
- **Interaction state rules** (tested for all 8 palettes in `brand-contrast.test.ts`): a hovered sidebar row differs from the sidebar by at least 1.15:1 and a selected row by 1.25:1; a hovered toolbar control by 1.15:1; the muted label stays at 4.5:1 on both; input and select borders (`--input`) reach 3:1 on the canvas (WCAG 1.4.11). Hover on ghost, outline and toggle controls uses `bg-accent`, never `bg-muted` or a fractional alpha of it. Input fills use `--control-fill`, not `--input`.

### Component roles

Source of truth: `components/ui/roles.ts` (`roles.test.ts` fails when a primitive has no entry or is missing from this table). Read the role before choosing a component; motion kinds are defined at the top of that file.

| Component | Role | Use | Tokens | Type | Motion |
|---|---|---|---|---|---|
| `alert` | status | Inline message that stays on the page: error, warning, info, success. | `--destructive` `--warning` `--info` `--success` `--card` | `text-ui` | none: Static. Wrap in FadeIn when it appears after a user action. Avoid: Do not use for transient confirmations; use Toaster. |
| `badge` | status | Short label or count next to a name (state, tier, language). | `--secondary` `--secondary-foreground` `--primary` `--destructive` | `text-caption` | none: Static. Avoid: Do not make it clickable; use Button or Toggle. |
| `button` | action | Any action. One primary per view; secondary, outline or ghost for the rest. | `--primary` `--primary-foreground` `--secondary` `--accent` `--destructive` `--ring` | `text-ui` | feedback: Colour and opacity change over 200 ms (`--motion-hover`); no scale or bounce. Avoid: No gradients, glow or inset highlights. Do not animate icon swaps unless the icon changes state. |
| `card` | container | Group of related content on the surface ladder. | `--card` `--card-foreground` `--border` `--card-radius` | `inherit` | enter-exit: Optional FadeIn (8 px drift, 240 ms) on first mount; Stagger (40 ms) for grids. Avoid: No shadows; depth comes from the border and surface step. |
| `checkbox` | selection | One choice in a form or list that takes effect on Save or on a later action. | `--primary` `--primary-foreground` `--input` `--ring` | `text-ui` | feedback: Box fill and check mark change with the default 200 ms transition. Avoid: Do not use the native checkbox input; it ignores the theme. |
| `collapsible` | structure | Disclosure that hides secondary content. A bordered one uses `<Collapsible framed>` (8 px control radius, `border-border/60`), since it sits beside fields; call sites never draw their own frame. One that a switch turns on is wrapped in `<Reveal>`. | `--border` `--muted-foreground` `--control-radius` | `text-ui` | reveal: Panel height and opacity animate over 240 ms (Base UI start and end styles); `<Reveal>` animates it in and out when it mounts. |
| `dialog` | overlay | Modal task or confirmation that blocks the page. | `--popover` `--popover-foreground` `--border` `--ring` | `text-ui` | enter-exit: Backdrop and panel fade over 200 ms; the panel also scales from 95%. Closes the same way. Avoid: Do not stack dialogs; no blur on the backdrop. |
| `input` | input | Single-line text, number, search or password entry. | `--input` `--background` `--foreground` `--placeholder` `--ring` `--destructive` | `text-ui` | feedback: Border and ring colour over 200 ms on focus. Avoid: Do not use a placeholder as the only label. |
| `kbd` | hint | Keyboard shortcut hint. | `--muted` `--muted-foreground` `--border` | `text-caption` | none: Static. |
| `label` | structure | Visible name for a form control; always bound with htmlFor or wrapping. | `--foreground` | `text-label` | none: Static. |
| `morph-icon` | icon | Icon that changes shape with state (play to pause, menu to close, sun to moon). | `currentColor` | `inherit` | morph: Spring "snappy", reducedMotion "user", stroke 1.75. Avoid: Do not use for icons that never change; use lucide-react. |
| `progress` | feedback | Determinate progress of a known task (download, render, install). | `--primary` `--secondary` `--muted-foreground` | `text-caption` | feedback: Indicator width eases over 240 ms. Avoid: Use Spinner when the duration is unknown. |
| `scroll-area` | structure | Scrollable region with a themed scrollbar. | `--border` `--muted-foreground` | `inherit` | feedback: Focus ring only; the scrollbar thumb changes colour over 200 ms. |
| `select` | selection | Pick one option from a list of five or more; use ToggleGroup for fewer. | `--input` `--popover` `--popover-foreground` `--accent` `--ring` | `text-ui` | enter-exit: List fades in and scales from 97% over 200 ms (Base UI start and end styles); items change colour over 200 ms. |
| `separator` | structure | Hairline between groups. | `--border` | `inherit` | none: Static. |
| `skeleton` | feedback | Placeholder shape while content loads. | `--muted` | `inherit` | loop: Tailwind animate-pulse; stops under reduced motion. Avoid: Do not use for tasks longer than a few seconds; show Progress. |
| `slider` | input | Pick a value in a range (speed, volume, strength). | `--primary` `--secondary` `--ring` | `text-label` | feedback: Thumb ring on focus over 200 ms; the value follows the pointer. |
| `sonner` | feedback | Transient toast confirming an action or reporting a background result. | `--popover` `--popover-foreground` `--border` `--destructive` `--success` | `text-ui` | enter-exit: Library default slide and fade; auto-dismiss. Avoid: Never the only place an error is shown. |
| `spinner` | feedback | Activity of unknown duration inside a button or small region. | `currentColor` | `inherit` | loop: Continuous rotation; must stop under reduced motion. |
| `switch` | selection | Setting that applies immediately (on or off). | `--primary` `--input` `--ring` | `text-ui` | feedback: Thumb translates and track colour changes with the default 200 ms transition. Avoid: Do not use when a Save step is needed; use a checkbox. |
| `tabs` | navigation | Switch between peer views inside one page. | `--muted` `--foreground` `--muted-foreground` `--ring` | `text-ui` | feedback: Active indicator and text colour change over 200 ms; the new panel fades in over 260 ms (`--motion-panel`, `--ease-settle`) with no slide. |
| `textarea` | input | Multi-line text entry (scripts, prompts, lyrics). | `--input` `--background` `--foreground` `--placeholder` `--ring` | `text-editor` | feedback: Border and ring colour over 200 ms on focus. |
| `toggle-group` | selection | Choose one or several from a short set (two to four) shown side by side. | `--secondary` `--accent` `--border` `--ring` | `text-label` | feedback: Colour and opacity change over 200 ms (`--motion-hover`); no scale or bounce. |
| `toggle` | selection | Single pressed or unpressed button (bold, mute, favourite). | `--accent` `--accent-foreground` `--ring` | `text-label` | feedback: Colour and opacity change over 200 ms (`--motion-hover`); no scale or bounce. Pair with MorphIcon when the icon changes with the state. |
| `tooltip` | hint | Name or explain an icon-only control; never essential information. Frosted glass in every theme (`surface-glass-tooltip`): `--popover` at 66% (58% dark) over a 20 px blur, a sheen from the top-left, a hairline edge lit along the top, a soft shadow, the 12 px radius and no arrow. `surface="theme"` (solid, with arrow) only where the glass cannot be read. Reduced transparency falls back to solid `--popover`. | `--popover` `--popover-foreground` `--tooltip-glass-*` | `text-caption` | enter-exit: Fades in and scales from 97% over 200 ms (Base UI start and end styles). Avoid: Do not put interactive content inside; do not invert it into a dark chip. |

Motion tokens (`globals.css` `--motion-*`, `--ease-standard`; `motionTokens` in `components/motion`):

| Token | Value | Used for |
|---|---|---|
| `--motion-fast` / `motionTokens.fast` | 160 ms | Chevron rotation, reduced-motion fades |
| `--motion-hover` / `motionTokens.hover` | 200 ms | Hover, focus ring, colour and icon-button state (default for every `transition-*` utility, on `--ease-settle`) |
| `--motion-panel` / `motionTokens.panel` | 260 ms | Page switch: content and panel column fade in together from 60% |
| Overlay in / out | 200 ms / 150 ms | Popovers, selects, tooltips, dropdown menus (`menuPopupClass`), fade plus scale from 97% |
| `--motion-base` / `motionTokens.base` | 240 ms | panel content, `FadeIn` |
| Route settle | 120 ms | Page switch from 60% opacity (`RouteFade`, `.secondary-sidebar`) |
| Group menu | 280 ms open, 180 ms close; items 320 ms, 60 ms apart | Rail group menu surface wipe and item cascade |
| `--motion-slow` / `motionTokens.slow` | 480 ms | Large reveals only (first-run steps, empty-state hero) |
| `--ease-standard` | `cubic-bezier(0.22, 1, 0.36, 1)` | Default ease for everything that enters |
| Settle ease | `cubic-bezier(0.33, 1, 0.68, 1)` | Cascades that must read as motion to the end (group menu items) |
| Morph spring | `snappy` | `MorphIcon` |

Motion grammar by function:

| Role | Enter | Exit | How |
|---|---|---|---|
| State change (hover, pressed, checked) | colour, 200 ms | colour, 200 ms | CSS transitions in the primitives |
| Inline show and hide (errors, notices, saved and status lines, toggled panels, results) | height from 0 and fade, 240 ms | height to 0 and fade, 150 ms | `<Reveal>{cond && …}</Reveal>`; the condition stays at the call site |
| Message inserted by a re-render (`role="alert"`, `role="status"`, `[data-slot=alert]`, `[data-reveal]`) | fade and 4 px rise, 240 ms | with its `Reveal` | global `@starting-style` rule in `globals.css` |
| Content swap (empty and list, placeholder and result) | fade and 4 px rise, 240 ms | fade, 120 ms, before the new state | `<Swap id={state}>` |
| Tab panel | fade, 260 ms (`--motion-panel`) | none (the old panel unmounts) | `TabsContent` `starting:opacity-0` |
| Overlay (popover, select, menu, tooltip, dialog) | fade and scale from 96 to 97%, 200 to 240 ms | fade and scale, 150 ms | Base UI `data-starting-style` / `data-ending-style`; hand-built popups use `usePresence` |
| Page | from 60% opacity, 120 ms | none | `RouteFade` |
| Agent dock and its launcher | dock: height from 0 and fade, 240 ms; launcher: fade and scale from 85%, 240 ms | dock: height to 0 and fade, 150 ms; launcher: fade and scale, 150 ms | the dock sits in `<Reveal>`, the launcher in `AnimatePresence` (`agent-dock-motion.test.ts`) |

Things that leave are faster than they arrived, and travel less. Nothing loops, bounces or moves on its own. Blocks already on screen when a page mounts do not animate (`Reveal` uses `initial={false}`). Reduced motion means no movement, not no animation: it drops translate, scale and height changes and keeps short fades, so a closing popup or message still fades instead of vanishing. `reveal.test.tsx` fails on a conditional error, alert or status block that is not wrapped in `Reveal`. `Reveal` reads the setting itself (`useReducedMotion`), since `reducedMotion="user"` drops only transforms and would leave the height change running (`reveal-reduced.test.tsx`). The Switch thumb slides and changes colour in one transition. `show-hide.test.ts` does the same for any block a person shows, whatever the state's type: a switch, a chosen option (`task === 'cover'`), a typed value or a picked row (`confirmation === row.id`). A wizard step settles in with `FadeIn`. The floating Agent launcher can be dragged anywhere and snaps to the nearest of the window's four edges when dropped, gliding there over 240 ms; it stays below the 52 px title bar, and Alt+arrows move it along its edge or across to another.

Motion kit (`components/motion`, `components/ui/morph-icon.tsx`):

- `MotionProvider`: Wrap the app once; reducedMotion "user" turns every motion component off for people who ask.
- `FadeIn`: Fade plus 4 px drift on mount. For a page section, a card or a result appearing after a user action.
- `Stagger`: Container that reveals StaggerItem children 40 ms apart. For grids and lists of at most about 12 items.
- `StaggerItem`: Child of Stagger.
- `RouteFade`: App shell wraps the routed page: opacity from 60% over 260 ms (`--motion-panel`; never from blank, since the old page has no exit), keyed on the top-level route segment. The control panel column runs the same settle (`.secondary-sidebar` in `globals.css`), so both columns change together.
- `MenuReveal` / `MenuRevealItem` and `menuSurfaceMotion`: the rail group menu's surface wipes open from the rail side over 340 ms (`motionTokens.reveal`) and closes the same way in 200 ms. It is a clip, never a fade, so it stays opaque and the panel under it never shows through, and it never pops in as an empty block. Its items settle in 35 ms apart over 340 ms each, rising 4 px, with ease-out cubic (ease-out quint stops too early and reads as a snap).
- `MorphIcon`: See morph-icon above.

## 5. Layout Principles

- Desktop app window with a 52 px draggable title bar and a 40 px footer. Workspace gap 1 rem, inset 1.5 rem.
- Dense by design: the Elevate web button height of 48 px does not apply; controls stay at 24 to 36 px.
- Left sidebar plus one workspace pane; panes use `workspace-titlebar` for the header.
- Three columns: the 56 px icon rail (64 px on macOS), the panel column (always open, resizable by its edge, never folded; the rail group menu lays over it) and the workspace pane.

## 6. Depth & Elevation

Flat. Depth comes from the surface ladder (bg, surface, surface-2, surface-3) and hairline borders. No drop shadows except `shadow-xs` on the primary button. No gradients, glow or glassmorphism in the default theme.

Layer order (z-index), lowest to highest:

| Layer | z-index | Examples |
|---|---|---|
| In-pane raised | `z-1` to `z-10` | Sticky table headers, row action overlays, timeline playhead |
| Floating in a pane | `z-20` | Floating toolbars inside a workspace pane |
| Panel overlay | `z-30` | Rail group menu over the panel column |
| App chrome | `z-40` | Agent dock, its launcher |
| Popups | `z-50` | Popovers, selects, menus, dialogs, tooltips, toasts (Base UI portals) |
| Window controls | `z-[60]` | Windows caption buttons, always clickable |
| Consent | `z-[70]` | First-run analytics consent, above everything |

Do not invent values between these layers; pick the layer by role.

## 7. Do's and Don'ts

**Do**
- Use semantic tokens in every component (`grep -rn "#[0-9a-f]\{6\}" components/ui` should stay empty).
- Pair every status colour with text or an icon.
- Keep primary actions graphite or off-white.
- Use 200 ms (`--motion-hover`, ease-out cubic) for hover and focus, 200 ms for overlays, 240 ms for panels (the control panel never animates its width: it does not fold, and window resizes or edge drags apply at once), 480 ms only for large reveals.
- Wrap new motion in `MotionProvider` descendants or use CSS transitions, so reduced motion applies.
- Add a unit test when adding a themed colour role; contrast must reach 4.5:1 for text.
- Keep Studio Classic and the other palettes selectable.

**Don't**
- No gradients, glows, coloured shadows or frosted surfaces in the default theme.
- No hue for the primary button, selection, focus ring or progress fill.
- No `--brand-*` variables or hex values inside components.
- No third font family; no Space Grotesk on body text.
- No loops, bounces, parallax or autoplaying animation.
- Do not use `MorphIcon` for icons that never change.
- Do not use `--brand-silver` text on light backgrounds.

## 8. Responsive Behavior

Desktop first. The Electron window opens at least 960 × 640 px (`electron/src/main/index.ts`); the browser build has no minimum, so layouts must still hold at 960 px and degrade to one column below it. The navigation is always the icon rail.

| Breakpoint | Width | Use |
|---|---|---|
| base | below 640 px | Browser build on small windows: one column, panel stacks above content |
| `sm` | 640 px | Two-column forms and card grids |
| `md` | 768 px | Side-by-side media and settings rows |
| `lg` | 1024 px | Three-column grids |
| `xl` | 1280 px | Wider editors and timelines |
| `2xl` | 1536 px | Extra columns on large screens only; never required to use a feature |

**Rules that keep text from collapsing or overflowing** (every new layout follows them; `components/ui/responsive-rules.test.ts` and `features/settings/settings-layout.test.tsx` guard them):

1. **A label beside controls keeps a floor.** In a side-by-side row the label column is `flex-[1_1_16rem] min-w-48` and the control group is `flex-[0_1_auto] min-w-0 flex-wrap`, so a wide control group wraps onto more lines instead of squeezing the title to one word per line. `SettingsRow` does this; a hand-built row copies it. Never pair a `flex-1` label (basis 0) with an unshrinkable control group.
2. **A form row with several fields stacks.** Three or more inputs, or any input with a long placeholder, use `SettingsRow layout="stacked"`: the fields sit under the label at every width and each grows from a basis wide enough for its placeholder (`min-w-40 flex-[1_1_14rem]`), so the row wraps before a placeholder is cut.
3. **No fixed width on a text field.** `Input`, `SelectTrigger` and `Textarea` that take words grow from a `min-w-*` floor with `flex-1`; a fixed width (`w-*`) is allowed only for short values (numbers, ports, timecodes) up to `w-28`.
4. **Every flex or grid child that can hold long text gets `min-w-0`**, so `truncate` and wrapping work and the child shrinks to its track. `<Reveal>` adds it itself; wrappers you write (a `motion.div`, a `details`) need it too.
5. **Warnings wrap, they are never truncated.** Truncate names and paths with a tooltip or title; a warning or error a person must read wraps with `[overflow-wrap:anywhere]`.
6. **Container queries follow the nearest container.** `SettingsContent` is the page container and each `SettingsRow variant="card"` is its own, so `@2xl:` inside a card means the card is 42 rem wide, not the page. Mark any other card or panel that uses `@` classes with `@container`.
7. **Check at 960 px** with the panel column at its default width, and with a long locale (Vietnamese, German) before calling a layout done.

Target sizes: pointer controls are 24 to 36 px high (default 32); rail items and primary icon buttons 40 px; anything used during recording or playback at least 32 px. The browser build on touch screens follows the 44 px minimum for primary actions. Widths to check by eye: 960, 1280, 1440 and 1920.

## 9. Agent Prompt Guide

**Quick reference**
- Canvas `#f8f8f6` / `#030305`, ink `#15191b` / `#f6f6f6`, muted `#575b5f` / `#a1a3a6`.
- Radius follows the Elevate token scale: control 8 px, card 12 px, surface 20 px. App code uses `rounded-lg` (or smaller) for controls, rows, icon tiles and blocks nested inside a card, and `rounded-(--card-radius)` for cards, panels, menus, banners and chat bubbles. `rounded-(--surface-radius)` is for the Dialog primitive (and the browser dialog stylesheet) only. `rounded-xl`, `rounded-2xl` and `rounded-3xl` stay inside `components/ui` only; `no-decorative-effects.test.ts` enforces this.
- Pane and theme CSS in `globals.css` that restyles a utility class (`.text-*`, `.bg-*`, `.border-*`) lives in `@layer utilities` with its scope inside `:where()`. Unlayered, it outranks every `hover:`, `aria-pressed:` and `data-active:` variant and freezes those states; `globals.test.ts` enforces this.
- Heights: 24, 28, 32, 36 px. A single button beside a segmented group takes the group's outer height: a `sm` ToggleGroup or a `segmentedFrameClass` row of `xs` buttons is 32 px, so the button next to it is `default` or `icon`.
- Anything a person shows or hides with a button, switch or checkbox opens and closes through `<Reveal>` (`show-hide.test.ts`).
- Motion: 160 / 240 / 480 ms, `cubic-bezier(0.22, 1, 0.36, 1)`.
- Headings Space Grotesk, UI Inter.

**When adding or changing UI**
1. Use components from `components/ui`; add variants there, not inline classes.
2. Take colours from semantic tokens. For a new role, add it to `t3-theme.css` and `lib/themes`, then run `bun scripts/export-mobile-tokens.ts` (the mobile apps share the tokens).
3. Run `bun run typecheck`, `bun run lint`, `cd electron && bun x vitest run src/renderer/src/lib/themes src/renderer/src/components`.
4. Check light and dark, the compact sidebar, and `prefers-reduced-motion`.
5. Update this file in the same change.

**Sample prompt**: "Add a settings row with a switch; put its explanation in `help=` (the HelpHint \"?\"), not `description=`. Use `components/ui`, semantic tokens only, 32 px controls, no new colours, and follow DESIGN.md §8 for widths."

## 10. Known Gaps

- `tokensMeasured` is false: values are read from source and the generated tokens, not from a running page. Compare computed styles in the browser pane against `t3-theme.css` once the backend is up.
- Error, warning and update colours are tested at 4.5:1 on canvas and surface for every palette (`brand-contrast.test.ts`). Success is monochrome (graphite / white). Info still comes from Tailwind blue steps, computed by hand, with no automated test.
- In dark mode `--update-foreground` is blue (`#51a2ff`) while light mode uses graphite; the update banner is therefore the one non-functional hue left. Decide whether to make it monochrome.
- Home is flat and monochrome (a test blocks hue classes). Setup, Music Studio and the Voice, Dub and Design screens keep their earlier layouts and were not checked visually in this pass.
- Breakpoints and target sizes are documented (section 8); the layout rules there are guarded by source tests (`responsive-rules.test.ts`, `settings-layout.test.tsx`), but jsdom cannot measure layout, so widths are still checked by eye.
- Headings outside the hierarchy table (a few `text-lg` titles in Clone, Dub, Tools and Transcriptions) predate it; move them to the table's levels when those screens are next touched.
- Mobile apps receive the new default through generated tokens but their screens were not reviewed.
- `electron/src/shared/` legacy components may still carry older colours and were not checked.
- `electron/public/signal-field.webp` is still the pink VoiceStudio-era waveform. The desktop app no longer shows it; the mobile Home screens and the Play feature graphic do. Replacing it is the owner's call.
- Brand guideline (`eVoice-brand/brand-guideline.md`) says buttons are 48 px and cards use a lighter hover lift; the desktop app intentionally uses its denser sizes.
