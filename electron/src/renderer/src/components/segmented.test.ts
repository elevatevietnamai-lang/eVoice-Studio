import { expect, it } from 'vitest';
import { chipTrayClass, segmentedFrameClass, segmentedItemFitClass } from './segmented';
import tabsSource from './ui/tabs.tsx?raw';
import toggleGroupSource from './ui/toggle-group.tsx?raw';

// Tailwind steps in px for the classes these frames use.
const RADIUS: Record<string, number> = { sm: 4, lg: 8, '(--card-radius)': 12 };
const PADDING: Record<string, number> = { '0.5': 2, '1': 4, '1.5': 6, '2': 8 };

function nested(classes: string) {
  const outer = RADIUS[/(?:^| )rounded-(\S+)/.exec(classes)![1]];
  const inset = PADDING[/(?:^| )p-(\S+)/.exec(classes)![1]];
  const inner = RADIUS[/\[&>\*\]:rounded-(\S+)/.exec(classes)![1]];
  return { outer, inset, inner };
}

it('keeps nested corners concentric: inner radius = outer radius - inset', () => {
  for (const classes of [segmentedFrameClass, chipTrayClass]) {
    const { outer, inset, inner } = nested(classes);
    expect(inner, classes).toBe(outer - inset);
  }
});

it('gives TabsList, ToggleGroup and Button groups one frame: 12 px, 4 px inset, 8 px items', () => {
  // Items keep the 8 px control corner of a lone Button: 4 px items inside an 8 px frame read as
  // square next to the buttons around them. The frame takes the card corner to stay concentric.
  for (const classes of [segmentedFrameClass, chipTrayClass])
    expect(nested(classes)).toEqual({ outer: 12, inset: 4, inner: 8 });
  expect(tabsSource).toMatch(/justify-center rounded-\(--card-radius\) p-1 /);
  expect(toggleGroupSource).toMatch(/gap-1 rounded-\(--card-radius\) bg-muted p-1 /);
  for (const source of [tabsSource, toggleGroupSource]) {
    expect(source).toMatch(/\brounded-lg border border-transparent/);
    expect(source).not.toMatch(/\brounded-sm\b|\brounded-md\b/);
  }
});

// Buttons, toggles and tabs are `whitespace-nowrap` on their own: in a `grid-cols-N` or `flex-1`
// row a long translated label ("Tái tạo bằng AI (LaMa)") drew over the next item.
it('lets a long label wrap inside its own item instead of running into the next one', () => {
  for (const size of ['xs', 'sm', 'default']) {
    for (const rule of ['min-w-0', 'shrink', 'whitespace-normal', 'h-auto'])
      expect(segmentedItemFitClass).toContain(`[&>[data-size=${size}]]:${rule}`);
  }
  // Icon-only items keep their square size.
  expect(segmentedItemFitClass).not.toMatch(/\[&>\*\]|data-size=icon/);
  for (const classes of [segmentedFrameClass, chipTrayClass]) {
    expect(classes).toContain(segmentedItemFitClass);
    // The chosen Button is raised off the frame like a pressed ToggleGroup item; a bare
    // `secondary` Button is the frame's own colour, so the choice did not show.
    expect(classes).toContain('[&>[data-variant=secondary]]:bg-background');
    expect(classes).toContain('dark:[&>[data-variant=secondary]]:bg-control-fill');
  }
  for (const source of [tabsSource, toggleGroupSource]) {
    expect(source).toMatch(/min-w-0 [^"]*whitespace-normal/);
    expect(source).not.toMatch(/whitespace-nowrap/);
  }
});

const sources = import.meta.glob(['../**/*.tsx', '!../**/*.test.tsx', '!./ui/**'], {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

it('never hand-builds a segmented frame: groups use segmentedFrameClass', () => {
  expect(Object.keys(sources).length).toBeGreaterThan(100);
  const hits = Object.entries(sources)
    // (These `\b`s were literal backspace characters, so the guard never matched anything.)
    .filter(([, source]) => /\brounded-(?:lg\b|sm\b|\(--card-radius\))[^'"`]*\bbg-muted p-1(?![.\d])/.test(source))
    .map(([file]) => file);
  expect(hits).toEqual([]);
});

// A row of Buttons that flip between secondary and ghost is a choice group: it sits in the shared
// frame (segmentedFrameClass, or chipTrayClass when it wraps), never as bare buttons in a flex row.
it('frames every choice group built from Buttons', () => {
  const hits: string[] = [];
  for (const [file, source] of Object.entries(sources)) {
    const lines = source.split('\n');
    lines.forEach((line, index) => {
      if (!/^\s*<div className="flex (?:flex-wrap )?(?:items-center )?gap-1"/.test(line)) return;
      const first = lines.slice(index + 1).find((next) => next.trim())?.trim() ?? '';
      if (!first.startsWith('<Button') && !first.startsWith('{')) return;
      const body = lines.slice(index + 1, index + 22).join('\n');
      if (/<Button\b/.test(body) && /\?\s*'secondary'\s*:\s*'ghost'/.test(body))
        hits.push(`${file}:${index + 1}`);
    });
  }
  expect(hits).toEqual([]);
});
