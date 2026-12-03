import { expect, it } from 'vitest';

// Source guards for DESIGN.md §8 (responsive layout). jsdom cannot measure
// layout, so the rules that keep text from collapsing or overflowing are checked in the source.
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
  .filter((file) => file.endsWith('.tsx') && !file.includes('.test.'))
  .map((file) => ({ file, text: fs.readFileSync(`${root}/${file}`, 'utf8') }));

const lineOf = (text: string, index: number) => text.slice(0, index).split('\n').length;

/**
 * A text field with a fixed width cuts its placeholder and value in a narrow pane ("en, de…
 * (trống = Toà…"). Fields that take words grow with `flex-1` from a `min-w-*` floor; a fixed
 * width is allowed only for short values (numbers, ports, timecodes) up to `w-28` (7 rem).
 */
/**
 * DialogContent sets `sm:max-w-sm`, which wins over an unprefixed `max-w-*` from 640 px up, so a
 * wider dialog must name its width with the same `sm:` prefix (the shortcut sheet was squeezed).
 */
it('widens a dialog with an sm: max-width so the default does not win', () => {
  const offenders: string[] = [];
  for (const { file, text } of sources) {
    for (const match of text.matchAll(/<DialogContent\b[\s\S]{0,400}?>/g)) {
      const classes = match[0].match(/className="([^"]*)"/)?.[1] ?? '';
      const plain = classes.split(/\s+/).some((name) => /^max-w-/.test(name));
      const prefixed = classes.split(/\s+/).some((name) => /^sm:max-w-/.test(name));
      if (plain && !prefixed) offenders.push(`${file}:${lineOf(text, match.index)}`);
    }
  }
  expect(offenders).toEqual([]);
});

it('never gives a text field a fixed width wider than a short number', () => {
  const offenders: string[] = [];
  for (const { file, text } of sources) {
    for (const match of text.matchAll(/<(Input|SelectTrigger|Textarea)\b[\s\S]{0,600}?\/?>/g)) {
      const className = match[0].match(/className=(?:"([^"]*)"|\{cn\(([^)]*)\))/);
      const classes = className?.[1] ?? className?.[2] ?? '';
      for (const [, size] of classes.matchAll(/(?<![\w:-])w-(\d+(?:\.\d+)?|\[[^\]]+\])(?!\w)/g)) {
        if (/^\d/.test(size) && Number(size) <= 28) continue;
        offenders.push(`${file}:${lineOf(text, match.index)} w-${size}`);
      }
    }
  }
  expect(offenders).toEqual([]);
});
