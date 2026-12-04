/**
 * Keeps agent-placed text inside the frame. OpenCut draws a text clip as given:
 * it never wraps or shrinks, so a headline sized for 16:9 runs off both edges
 * of a 9:16 frame. Every agent path that sets text, its size or its scale
 * fits it here, measured with the same font string the renderer and export use.
 */
import { DEFAULTS } from '@/lib/opencut/vendor/timeline/defaults';
import { setCanvasLetterSpacing, type TextCanvasContext } from '@/lib/opencut/vendor/text/layout';
import { resolveTextLayout, type TextFontStyle, type TextFontWeight } from '@/lib/opencut/vendor/text/primitives';

/** Share of the frame width text may use (the rest is the side margins). */
export const TEXT_SAFE_WIDTH = 0.9;
/** Share of the frame height a text block may use. */
export const TEXT_SAFE_HEIGHT = 0.8;
/** Smallest size fitting may shrink to; below it the text is wrapped further instead. */
const MIN_FIT_FONT_SIZE = 1;

export interface FitInput {
  content: string;
  fontSize: number;
  fontFamily: string;
  fontWeight?: TextFontWeight;
  fontStyle?: TextFontStyle;
  letterSpacing?: number;
  lineHeight?: number;
}

export interface FitResult {
  content: string;
  fontSize: number;
  lines: number;
  /** Widest line as a share of the frame width, at scale 1. */
  width: number;
  /** Block height as a share of the frame height, at scale 1. */
  height: number;
}

/** Width in pixels of one line drawn with `font` (the canvas font string). */
export type LineMeasure = (line: string, font: string, letterSpacing: number, fontPixels: number) => number;

/**
 * Conservative width estimate for when no canvas exists (tests, workers):
 * capitals and digits run wider than lower case, and bold wider still.
 */
export function estimateLineWidth(line: string, font: string, letterSpacing: number, fontPixels: number): number {
  const bold = /\bbold\b|\b[6-9]00\b/.test(font) ? 1.06 : 1;
  let units = 0;
  for (const char of line) {
    if (char === ' ') units += 0.3;
    else if (/[A-Z0-9@#%&MW]/.test(char)) units += 0.7;
    else if (/[a-z]/.test(char)) units += 0.56;
    else units += 0.75; // accents, CJK and symbols: assume wide
  }
  return units * fontPixels * bold + letterSpacing * Math.max(0, [...line].length - 1);
}

/** Largest horizontal scale a clip reaches: its static scale or any scale keyframe. */
export function textScale(clip: { params: Record<string, unknown>; animations?: unknown }): number {
  const values: number[] = [];
  const base = clip.params['transform.scaleX'];
  if (typeof base === 'number') values.push(base);
  const path = (clip.animations as Record<string, { keys?: { value?: unknown }[] }> | undefined)?.['transform.scaleX'];
  for (const key of path?.keys ?? []) if (typeof key.value === 'number') values.push(key.value);
  return Math.max(1, ...values.filter(Number.isFinite));
}

let context: TextCanvasContext | null | undefined;
function canvasContext(): TextCanvasContext | null {
  if (context !== undefined) return context;
  context = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(1, 1).getContext('2d') : null;
  return context;
}

/** Measures with a real canvas when there is one, else estimates. */
export const measureLine: LineMeasure = (line, font, letterSpacing, fontPixels) => {
  const ctx = canvasContext();
  if (!ctx) return estimateLineWidth(line, font, letterSpacing, fontPixels);
  ctx.font = font;
  setCanvasLetterSpacing({ ctx, letterSpacingPx: letterSpacing });
  return ctx.measureText(line).width;
};

function layout(input: FitInput, fontSize: number, canvasHeight: number) {
  return resolveTextLayout({
    text: {
      content: input.content,
      fontSize,
      fontFamily: input.fontFamily,
      fontWeight: input.fontWeight ?? 'bold',
      fontStyle: input.fontStyle ?? 'normal',
      textAlign: 'center',
      letterSpacing: input.letterSpacing ?? DEFAULTS.text.letterSpacing,
      lineHeight: input.lineHeight ?? DEFAULTS.text.lineHeight,
    },
    canvasHeight,
  });
}

/** Greedy word wrap that keeps the line breaks the text already has. */
function wrap(content: string, fits: (line: string) => boolean): string[] {
  const out: string[] = [];
  for (const paragraph of content.split('\n')) {
    let line = '';
    for (const word of paragraph.split(/[ \t]+/).filter(Boolean)) {
      const candidate = line ? `${line} ${word}` : word;
      if (line && !fits(candidate)) {
        out.push(line);
        line = word;
      } else line = candidate;
    }
    out.push(line);
  }
  return out;
}

/** Size and extent of text as it stands, without changing it. */
export function measureText(
  input: FitInput,
  canvas: { width: number; height: number },
  measure: LineMeasure = measureLine,
): FitResult {
  const resolved = layout(input, input.fontSize, canvas.height);
  const lines = input.content.split('\n');
  const widest = Math.max(0, ...lines.map((line) => measure(line, resolved.fontString, resolved.letterSpacing, resolved.scaledFontSize)));
  return {
    content: input.content,
    fontSize: input.fontSize,
    lines: lines.length,
    width: widest / canvas.width,
    height: (lines.length * resolved.lineHeightPx) / canvas.height,
  };
}

/**
 * Wraps text at word boundaries to the safe width, then shrinks it only when
 * a single word is still too wide or the wrapped block is too tall. `maxScale` is the largest scale the clip is
 * animated to, so a zoom-in does not push it back off the frame.
 */
export function fitText(
  input: FitInput,
  canvas: { width: number; height: number },
  maxScale = 1,
  measure: LineMeasure = measureLine,
): FitResult {
  const limit = (canvas.width * TEXT_SAFE_WIDTH) / Math.max(1, maxScale);
  let fontSize = input.fontSize;
  // Each pass shrinks strictly (rounded down to 0.1) and stops at the minimum.
  for (;;) {
    const resolved = layout(input, fontSize, canvas.height);
    const width = (line: string) => measure(line, resolved.fontString, resolved.letterSpacing, resolved.scaledFontSize);
    const lines = wrap(input.content, (line) => width(line) <= limit);
    const widest = Math.max(0, ...lines.map(width));
    const tall = lines.length * resolved.lineHeightPx * Math.max(1, maxScale) > canvas.height * TEXT_SAFE_HEIGHT;
    if ((widest <= limit && !tall) || fontSize <= MIN_FIT_FONT_SIZE) {
      return {
        content: lines.join('\n'),
        fontSize,
        lines: lines.length,
        width: widest / canvas.width,
        height: (lines.length * resolved.lineHeightPx) / canvas.height,
      };
    }
    const ratio = widest > limit ? limit / widest : 0.9; // too tall: step down and re-wrap
    fontSize = Math.max(MIN_FIT_FONT_SIZE, Math.floor(fontSize * ratio * 10) / 10);
  }
}
