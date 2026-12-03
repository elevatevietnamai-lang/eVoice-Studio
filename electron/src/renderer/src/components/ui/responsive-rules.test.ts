import { expect, it } from 'vitest';

// Source guards for DESIGN.md §8 (responsive layout) and §4 (help hints). jsdom cannot measure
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

/** Visible on purpose: they explain what leaves the machine or warn about a restart. */
const visibleDescriptions = new Set([
  'account.features_desc',
  'account.sync_desc',
  'permissions.desc',
  'sharing.ports_note',
]);

/**
 * Helper text that explains a setting belongs behind the "?" HelpHint (`hint=`), not in a
 * paragraph under the title. `description=` stays for metadata, state, warnings and errors.
 */
it('puts settings helper text behind a hint', () => {
  const offenders: string[] = [];
  for (const { file, text } of sources) {
    for (const match of text.matchAll(/description=\{t\('([\w.]+)'/g)) {
      const key = match[1];
      if (!/(_hint|_help|\.help|_desc|\.desc|_sub|_why|_note|_placeholder)$/.test(key)) continue;
      if (visibleDescriptions.has(key)) continue;
      // Only SettingsRow takes `hint`; dialogs keep their `description`.
      const before = text.slice(Math.max(0, match.index - 400), match.index);
      if (before.lastIndexOf('<SettingsRow') < before.lastIndexOf('<')) continue;
      offenders.push(`${file}:${lineOf(text, match.index)} ${key}`);
    }
  }
  expect(offenders).toEqual([]);
});
