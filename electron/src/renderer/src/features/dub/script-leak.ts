/**
 * CJK letters left in a translation into a non-CJK language (mirrors `cjk_leak` in
 * `backend/services/translator.py`). The backend stamps `translate_script_leak` only on rows it
 * translates; agent translation, pasted translations and hand edits clear that flag, so a line
 * such as "configuiVX phiên bản" followed by two Han characters went unflagged. The editor derives
 * it from the text on screen instead, whichever path produced the line.
 */
const CJK_TARGET_BASES = new Set(['zh', 'ja', 'ko', 'yue', 'cmn', 'wuu', 'lzh', 'zho', 'jpn', 'kor']);
const CJK_LETTER = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu;
const LETTER = /\p{L}/u;

export function scriptLeak(text: string, targetLang: string | null | undefined): string {
  const base = (targetLang || '').replace('_', '-').split('-')[0].toLowerCase();
  if (!base || CJK_TARGET_BASES.has(base)) return '';
  return (text.match(CJK_LETTER) || []).filter((char) => LETTER.test(char)).join('');
}

/** The leak to flag on a segment row: the backend's stamp, else what the translated text shows.
 * A row that is still the source text (not translated yet) is never flagged. */
export function segmentScriptLeak(
  segment: { text: string; text_original?: string; translate_script_leak?: string },
  targetLang: string | null | undefined,
): string {
  if (segment.translate_script_leak) return segment.translate_script_leak;
  if (!segment.text_original || segment.text === segment.text_original) return '';
  return scriptLeak(segment.text, targetLang);
}
