import { expect, it } from 'vitest';

const fs = (
  globalThis as unknown as {
    process: {
      getBuiltinModule(id: 'node:fs'): {
        readFileSync(path: string, encoding: 'utf8'): string;
        readdirSync(path: string, options: { recursive: true }): string[];
      };
    };
  }
).process.getBuiltinModule('node:fs');

const root = 'src/renderer/src';
const sources = fs
  .readdirSync(root, { recursive: true })
  .map((file) => file.replace(/\\/g, '/'))
  .filter((file) => /\.tsx?$/.test(file) && !file.includes('.test.'))
  .map((file) => ({ file, text: fs.readFileSync(`${root}/${file}`, 'utf8') }));

/**
 * Tailwind v4's scale-*, translate-* and rotate-* utilities set the `scale`, `translate` and
 * `rotate` properties, not `transform`. A `transition-[opacity,transform]` therefore faded an
 * overlay but snapped its 97% scale (DESIGN.md: overlays fade and scale in).
 */
it('transitions the property each motion utility actually sets', () => {
  const offenders: string[] = [];
  for (const { file, text } of sources) {
    for (const [cls] of text.matchAll(
      /["'`][^"'`]*(?:starting-style|ending-style|popup-open|open)[^"'`]*["'`]/g,
    )) {
      const transition = cls.match(/transition-\[([^\]]+)\]/)?.[1];
      if (!transition) continue;
      for (const property of ['scale', 'translate', 'rotate']) {
        if (
          // Only a value a state variant changes (`data-starting-style:scale-…`) is animated;
          // a static `-translate-x-1/2` that centres a dialog is not.
          new RegExp(`:-?${property}-`).test(cls) &&
          !transition.split(',').includes(property)
        )
          offenders.push(`${file}: ${property} not in transition-[${transition}]`);
      }
    }
  }
  expect(offenders).toEqual([]);
});

/**
 * Blocks whose state is not a boolean move the same way, since a choice, a typed value or a picked
 * row shows them just as a switch does: Music task options (`musicTask === 'cover'`), inline
 * confirmations (`confirmation === row.id`), the dub bulk-selection bar and segment options.
 * Only boolean states were checked, so all of these popped in.
 */
const settledElsewhere = new Set([
  // The whole step settles in through FadeIn on the keyed <main>; each step is one branch of it.
  'components/setup-gate.tsx step',
  // An inline field in the split toolbar row: a height reveal would shift the row's controls.
  'features/longform/story-editor.tsx splitMode',
]);

/** A block a person shows with a button, switch, choice or input opens through `<Reveal>`. */
it('reveals user-toggled blocks instead of popping them in', () => {
  const block =
    '(div|section|form|p|ul|ol|fieldset|Collapsible|Row|Card|Alert|label|details|table|SettingsRow)';
  const offenders: string[] = [];
  for (const { file, text } of sources) {
    if (!file.endsWith('.tsx') || file.startsWith('components/ui/')) continue;
    const states = [...text.matchAll(/const \[(\w+),\s*(set\w+)\]\s*=\s*useState\b/g)];
    for (const [, state, setter] of states) {
      const userDriven = new RegExp(
        `on(Click|CheckedChange|OpenChange|PressedChange|ValueChange|Toggle)=\\{[^}]*${setter}|${setter}\\(\\(?\\w*\\)? =>`,
      ).test(text);
      if (!userDriven) continue;
      const pattern = new RegExp(
        `\\{\\s*!?${state}\\b[^{}\\n]{0,40}?&&\\s*\\(\\s*<${block}\\b`,
        'g',
      );
      for (const match of text.matchAll(pattern)) {
        const before = text.slice(Math.max(0, match.index - 160), match.index);
        if (
          !/<(Reveal|AnimatePresence|Swap)\b[^>]*>\s*$/.test(before) &&
          !settledElsewhere.has(`${file} ${state}`)
        )
          offenders.push(`${file}:${text.slice(0, match.index).split('\n').length} ${state}`);
      }
    }
  }
  expect(offenders).toEqual([]);
});

/**
 * The rule above only knew boolean state, a fixed tag list and short conditions, so disclosures
 * keyed by an id (`expandedSegmentId === segment.id`), a confirm row (`pending === project.id`)
 * or a component (`<GlossaryPanel>`) still popped in and out. Any user-driven disclosure state,
 * of any type, opening any element, goes through `<Reveal>`.
 */
it('reveals every user-driven disclosure, whatever its state type or element', () => {
  const allowed = new Set([
    // Mounts inside its own <details>, whose open animation ends on `auto` and so includes it.
    'components/setup-recovery.tsx: opened',
    // A side column of the workflow grid, not a block in the flow; it swaps with the inspector.
    'features/workflows/workflows-page.tsx: runnerOpen',
    // Removed when the dub project list moves to the Projects page; not worth reworking first.
    'features/dub/dub-projects.tsx: confirmation',
  ]);
  const disclosure = /^(open|opened|\w*Open|expanded\w*|\w*Expanded|confirm\w*|pending\w*)$/;
  const offenders: string[] = [];
  for (const { file, text } of sources) {
    if (!file.endsWith('.tsx') || file.startsWith('components/ui/')) continue;
    for (const [, state, setter] of text.matchAll(
      /const \[(\w+),\s*(set\w+)\]\s*=\s*useState\b/g,
    )) {
      if (!disclosure.test(state)) continue;
      const userDriven = new RegExp(
        `on(Click|CheckedChange|OpenChange|PressedChange|ValueChange|Toggle)=\\{[^}]*${setter}|${setter}\\(\\(?\\w*\\)? =>`,
      ).test(text);
      if (!userDriven) continue;
      const pattern = new RegExp(`\\{\\s*!?${state}\\b[^{}\\n]{0,120}?&&\\s*\\(?\\s*<[A-Za-z]`, 'g');
      for (const match of text.matchAll(pattern)) {
        const before = text.slice(Math.max(0, match.index - 160), match.index);
        const key = `${file}: ${state}`;
        if (!/<(Reveal|AnimatePresence|Swap)\b[^>]*>\s*$/.test(before) && !allowed.has(key))
          offenders.push(key);
      }
    }
  }
  expect(offenders).toEqual([]);
});

/**
 * A `<details>` whose `open` comes from React state snapped open or shut whenever that state
 * changed from code (an accordion, a preset that closes its card, a script that opens one), and
 * assigning `.open` did the same. Both go through lib/details-motion.ts instead:
 * `<ControlledDetails open onOpenChange>`, `useDetailsOpen` or `setDetailsOpen`.
 */
it('opens and closes cards from code through the details animation', () => {
  const offenders: string[] = [];
  for (const { file, text } of sources) {
    if (file === 'lib/details-motion.ts') continue;
    for (const match of text.matchAll(/<details\b[^>]*?\sopen=\{(\w+)/g))
      // A fixed first state the card never changes from code is fine.
      if (match[1] !== 'defaultOpen') offenders.push(`${file}: <details open={${match[1]}}>`);
    for (const match of text.matchAll(/\w+\.open = (?:true|false)\b/g))
      offenders.push(`${file}: ${match[0]}`);
  }
  expect(offenders).toEqual([]);
});
