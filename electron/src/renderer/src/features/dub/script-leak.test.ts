import { expect, it } from 'vitest';
import { scriptLeak, segmentScriptLeak } from './script-leak';

const han = String.fromCodePoint(0x65d7, 0x8230); // two Han letters, kept out of literal source
const kana = String.fromCodePoint(0x30ab); // katakana KA

it('finds CJK letters left in a non-CJK translation', () => {
  expect(scriptLeak(`configuiVX phiên bản${han}`, 'vi')).toBe(han);
  expect(scriptLeak(`Hello ${kana}`, 'en-US')).toBe(kana);
  expect(scriptLeak('Không có gì sót lại', 'vi')).toBe('');
});

it('never flags a CJK target or an unknown target', () => {
  expect(scriptLeak(han, 'zh')).toBe('');
  expect(scriptLeak(han, 'ja')).toBe('');
  expect(scriptLeak(han, 'zh_TW')).toBe('');
  expect(scriptLeak(han, '')).toBe('');
});

it('flags agent, pasted and edited lines, but not rows that are still the source text', () => {
  const source = `config${han}`;
  // Agent translation cleared the backend stamp; the text still carries Han letters.
  expect(segmentScriptLeak({ text: `phiên bản${han}`, text_original: source }, 'vi')).toBe(han);
  // Not translated yet: the row shows the source text, which is not a leak.
  expect(segmentScriptLeak({ text: source, text_original: source }, 'vi')).toBe('');
  // The backend stamp wins when present.
  expect(
    segmentScriptLeak(
      { text: 'x', text_original: source, translate_script_leak: han },
      'vi',
    ),
  ).toBe(han);
});
