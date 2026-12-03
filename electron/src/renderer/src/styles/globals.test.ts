import { expect, it } from 'vitest';

// vitest stubs `.css` imports (`css: false`), so read the file through Node directly.
const nodeProcess = (
  globalThis as unknown as {
    process: {
      getBuiltinModule(id: 'node:fs'): { readFileSync(path: string, encoding: 'utf8'): string };
    };
  }
).process;
const css = nodeProcess
  .getBuiltinModule('node:fs')
  .readFileSync('src/renderer/src/styles/globals.css', 'utf8');

/** Tailwind v4 preflight leaves buttons on the arrow cursor, so the base layer must restore the hand. */
it('shows a pointer on clickable controls and not-allowed on disabled ones', () => {
  const start = css.indexOf('cursor: pointer;');
  expect(start).toBeGreaterThan(0);
  const rule = css.slice(css.lastIndexOf(':is(', start), start);
  for (const selector of [
    'button',
    "[role='tab']",
    "[role='switch']",
    "[role='option']",
    'summary',
  ]) {
    expect(rule, selector).toContain(selector);
  }
  expect(css).toContain('cursor: not-allowed;');
});

it('themes every scrollbar with a slim thumb, no arrow buttons and a stronger hover', () => {
  expect(css).toContain('*::-webkit-scrollbar-thumb');
  expect(css).toMatch(/\*::-webkit-scrollbar-button\s*\{\s*display: none;/);
  expect(css).toContain('--scrollbar-thumb-hover');
  expect(css).not.toMatch(/scrollbar-color:/);
});

/** The default Studio theme is flat (DESIGN.md): glass effects may only reach the named palettes. */
it('keeps glass effects off the default theme', () => {
  const selectors = css.match(/html[^{,]*\[data-glass='true'\][^{,]*/g) ?? [];
  expect(selectors.length).toBeGreaterThan(5);
  for (const selector of selectors) expect(selector, selector).toContain('[data-theme-id]');
});

/** DESIGN.md follows the Elevate radius scale: control 8 px, card and menu 12 px, large floating surface 20 px. */
it('pins the Elevate radius scale', () => {
  expect(css).toContain('--control-radius: 0.5rem;');
  expect(css).toContain('--card-radius: 0.75rem;');
  expect(css).toContain('--surface-radius: 1.25rem;');
  const read = (file: string) =>
    nodeProcess.getBuiltinModule('node:fs').readFileSync(`src/renderer/src/${file}`, 'utf8');
  for (const field of ['components/ui/input.tsx', 'components/ui/textarea.tsx']) {
    expect(read(field), field).toContain('rounded-(--control-radius)');
  }
  expect(read('components/ui/dialog.tsx')).toContain('rounded-(--surface-radius)');
  expect(read('components/ui/select.tsx')).toMatch(
    /SelectPrimitive\.Popup[\s\S]*?rounded-\(--card-radius\)/,
  );
});

/**
 * Selected and pressed rows are flat (DESIGN.md): no 2 px accent bar and no primary tint. The
 * library pane kept both in this file after the components dropped them, because no guard read it.
 */
it('keeps selected and pressed states flat, with no accent bars or primary tints', () => {
  expect(css).not.toMatch(/inset\s+-?\d+px\s+0\s+0\s+var\(--primary\)/);
  const rules = [
    ...css.matchAll(/([^{}]*\[(?:aria-pressed|aria-selected|data-selected)[^{}]*)\{([^{}]*)\}/g),
  ];
  expect(rules.length).toBeGreaterThan(0);
  const tinted = rules
    .filter(([, , body]) =>
      /(?:background|border-color|box-shadow)\s*:[^;]*var\(--primary\)/.test(body),
    )
    .map(([, selector]) => selector.trim());
  expect(tinted).toEqual([]);
});

/**
 * Panel sections and cards are not controls, so they get no hover or focus-within feedback: a
 * border that lights up under the pointer promises a click that does nothing (DESIGN.md).
 */
it('gives static panel sections and cards no hover or focus-within effect', () => {
  const rules = [...css.matchAll(/([^{}]+)\{[^{}]*\}/g)].map(([, selector]) => selector);
  const containerStates = rules.filter((selector) =>
    /:is\([^)]*\b(?:section|form|details)\b[^)]*\):(?:hover|focus-within)/.test(selector),
  );
  expect(containerStates).toEqual([]);
});

/** Fields keep the primitive's own surface and focus state; panes never restyle them from here. */
it('never restyles input, textarea or select surfaces from the shared CSS', () => {
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)];
  const restyled = rules
    .filter(([, selector]) => /\b(?:input|textarea)\b|\[role='combobox'\]/.test(selector))
    .filter(([, , body]) => /\b(?:background(?:-color)?|border-color|box-shadow)\s*:/.test(body))
    .map(([, selector]) => selector.trim());
  expect(restyled).toEqual([]);
});

/** Expanding cards (<details>) are animated by lib/details-motion.ts; a ::details-content
 * transition would fight it and close in two steps. */
it('leaves details height to the script controller', () => {
  expect(css).not.toMatch(/::details-content\s*\{[^}]*transition/);
});

/**
 * A closing card keeps `open` until its height animation ends. Chevrons (`group-open:rotate-*`)
 * and open-card title colours used to turn back only then, a visible snap after the body had
 * already collapsed. The `open` variant and every `details[open]` style rule skip a card marked
 * `data-closing`; only the spacing under an open title stays, because the closing height is
 * measured with it.
 */
it('treats a closing card as closed in every open style', () => {
  expect(css).toMatch(
    /@custom-variant open \(&:is\(\[open\]:not\(\[data-closing='true'\]\), :popover-open, :open:not\(\[data-closing='true'\]\)\)\);/,
  );
  const selectors = [...css.matchAll(/([^{};/]+)\{/g)]
    .map(([, selector]) => selector.replace(/\s+/g, ' ').trim())
    .filter((selector) => selector.includes('details[open]'));
  expect(selectors.length).toBeGreaterThan(0);
  for (const selector of selectors)
    for (const part of selector.split(','))
      if (part.includes('details[open]') && !/> summary \+ \*$/.test(part.trim()))
        expect(part).toContain("details[open]:not([data-closing='true'])");
});

/** Elevate: success is monochrome in the default theme; only warnings and errors carry a hue. */
it('keeps the default success colour on the brand graphite and white', () => {
  const theme = nodeProcess
    .getBuiltinModule('node:fs')
    .readFileSync('src/renderer/src/styles/t3-theme.css', 'utf8');
  const success = [...theme.matchAll(/--success(?:-foreground)?:\s*([^;]+);/g)].map((m) => m[1]);
  expect(success.length).toBeGreaterThanOrEqual(4);
  for (const value of success) expect(value).toMatch(/--brand-(?:graphite|white)|--app-theme/);
});

/** A click (or focus a popup hands back after one) shows no ring; keyboard focus and text fields keep it. */
it('drops the focus ring after pointer input only', () => {
  const rule = css.slice(css.indexOf("html[data-input-modality='pointer'] :focus-visible"));
  expect(rule).toContain(':not(input, textarea');
  expect(rule).toContain('--tw-ring-shadow: 0 0 #0000;');
  expect(rule).toContain('--ring: transparent;');
  expect(css).toContain(
    "html[data-input-modality='pointer'] [data-slot='select-trigger']:focus-visible",
  );
  expect(css).not.toContain("data-input-modality='keyboard'");
});

/** Top-level rules outside any `@layer`, with their selectors (nested `@media` included). */
function unlayeredRules(source: string): { selector: string; body: string }[] {
  const text = source.replace(/\/\*[\s\S]*?\*\//g, '');
  const rules: { selector: string; body: string }[] = [];
  const walk = (chunk: string) => {
    let depth = 0;
    let head = 0;
    let open = 0;
    for (let i = 0; i < chunk.length; i += 1) {
      if (chunk[i] === '{') {
        if (depth === 0) open = i;
        depth += 1;
      } else if (chunk[i] === '}') {
        depth -= 1;
        if (depth === 0) {
          const selector = chunk.slice(head, open).trim();
          const body = chunk.slice(open + 1, i);
          if (/^@(media|supports|container)/.test(selector)) walk(body);
          else if (!selector.startsWith('@')) rules.push({ selector, body });
          head = i + 1;
        }
      }
    }
  };
  walk(text);
  return rules;
}

/**
 * Unlayered CSS outranks every Tailwind utility, so an unlayered rule that recolours a utility
 * class freezes its state variants: `[data-slot=…] .text-muted-foreground` kept segmented tabs,
 * disclosure triggers and ghost buttons from changing colour on hover or when pressed.
 */
it('never recolours a utility class from unlayered CSS', () => {
  const offenders = unlayeredRules(css).filter(
    ({ selector, body }) =>
      /\.(text|bg|border)-[a-z]/.test(selector) && /(^|[;\s])(color|background(-color)?)\s*:/.test(body),
  );
  expect(offenders.map(({ selector }) => selector)).toEqual([]);
});

/**
 * A pane may give Buttons a role colour (toolbar, navigation row) only from `@layer utilities` with
 * its scope inside `:where()`. Unlayered, `.workspace-titlebar [data-slot='button']` repainted
 * outline and secondary buttons in the title bar with the toolbar hover, and the navigation row
 * rule froze `hover:text-foreground` on every row of the Projects, Gallery and Tools panels.
 */
it('never recolours the Button primitive from unlayered CSS', () => {
  const offenders = unlayeredRules(css)
    .filter(({ body }) => /(^|[;\s])(color|background(-color)?)\s*:/.test(body))
    .flatMap(({ selector }) => selector.split(','))
    .map((part) => part.trim())
    .filter((part) => /\[data-slot='button'\](?::[a-z-]+|\[[^\]]+\])*$/.test(part));
  expect(offenders).toEqual([]);
  // The roles still exist, layered: ghost-only in the title bar, every navigation row.
  expect(css).toMatch(
    /@layer utilities \{\s*:where\(\.workspace-titlebar \[data-variant='ghost'\]\)\[data-slot='button'\]/,
  );
  expect(css).toMatch(
    /:where\(\s*\.secondary-sidebar\[data-variant='navigation'\][^)]*\)\[data-slot='button'\]:hover/,
  );
});

/**
 * An open card in a control panel separates its title from its body with space alone, like the
 * framed Collapsible (DESIGN.md: Expanding cards); a rule under the summary was dropped.
 */
it('draws no divider under an open card title', () => {
  expect(css).not.toMatch(/details\[open\]\s*>\s*summary\s*\{[^}]*border-bottom/);
});

/** Tailwind v4's `group-open:rotate-180` sets `rotate`, so the chevron transition must name it. */
it('turns disclosure chevrons smoothly', () => {
  const rule = css.slice(css.indexOf('details > summary .lucide-chevron-down'));
  expect(rule.slice(0, rule.indexOf('}'))).toMatch(/transition-property:[^;]*\brotate\b/);
});
