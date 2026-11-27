/**
 * Deterministic edits the agent's skills are built on, so a cut lands exactly
 * where the timings say instead of where a model guesses:
 *
 * - `speechKeepRanges`: what to keep of a talking-head clip from the local
 *   speech engine's per-word timings, dropping filler words and long pauses
 *   (`talking-head-cut`);
 * - `keepRanges`: keeps only some stretches of a clip, splitting it and
 *   deleting the rest (`talking-head-cut`, `long-to-short`, `highlight`);
 * - `alignToBeats`: moves every cut on the main track onto the music's beat
 *   grid (`bgm-align`).
 */
import { MAIN_TRACK_ID, MIN_CLIP_SECONDS, findElement, secondsOf, type EditorProject, type ElementRef } from '../project';
import { deleteElement, splitElement, trimElement } from '../timeline-ops';
import { overlapTicks } from '../transitions';

export interface TimedWord {
  word: string;
  start: number;
  end: number;
}

export type Range = [number, number];

/** Words that carry no meaning when said alone (lower case, without punctuation). */
export const DEFAULT_FILLERS: readonly string[] = [
  'um', 'uh', 'erm', 'er', 'ah', 'hmm', 'mm', 'uhm', 'like', 'you know',
  // Vietnamese
  'ờ', 'ừ', 'ừm', 'à', 'ạ', 'ơ', 'thì là', 'kiểu như',
];

export interface SpeechCutOptions {
  fillers?: readonly string[];
  /** A silence longer than this (seconds) is shortened to `keepPause`. */
  maxPause?: number;
  keepPause?: number;
  /** Seconds kept before the first and after the last kept word. */
  pad?: number;
}

const clean = (word: string) =>
  word
    .toLocaleLowerCase()
    .replace(/[\p{P}\p{S}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');

/** Merges overlapping or touching ranges, in order. */
export function mergeRanges(ranges: readonly Range[], gap = 0): Range[] {
  const sorted = ranges.filter(([a, b]) => b > a).map(([a, b]) => [a, b] as Range).sort((x, y) => x[0] - y[0]);
  const merged: Range[] = [];
  for (const range of sorted) {
    const last = merged[merged.length - 1];
    if (last && range[0] <= last[1] + gap) last[1] = Math.max(last[1], range[1]);
    else merged.push(range);
  }
  return merged;
}

/**
 * Stretches of speech to keep, in the words' own clock. Filler words (one or
 * two words long, as in `fillers`) are dropped, and pauses longer than
 * `maxPause` shrink to `keepPause`, half kept on each side.
 */
export function speechKeepRanges(words: readonly TimedWord[], options: SpeechCutOptions = {}): Range[] {
  const fillers = new Set((options.fillers ?? DEFAULT_FILLERS).map(clean));
  const maxPause = options.maxPause ?? 0.6;
  const keepPause = Math.min(options.keepPause ?? 0.2, maxPause);
  const pad = options.pad ?? 0.1;
  const timed = words
    .filter((word) => Number.isFinite(word.start) && Number.isFinite(word.end) && word.end > word.start)
    .sort((a, b) => a.start - b.start);
  const keep: TimedWord[] = [];
  for (let i = 0; i < timed.length; i++) {
    const one = clean(timed[i].word);
    const two = i + 1 < timed.length ? `${one} ${clean(timed[i + 1].word)}` : '';
    if (two && fillers.has(two)) {
      i++;
      continue;
    }
    if (!one || fillers.has(one)) continue;
    keep.push(timed[i]);
  }
  if (!keep.length) return [];
  const ranges: Range[] = [];
  let start = Math.max(0, keep[0].start - pad);
  let end = keep[0].end;
  for (const word of keep.slice(1)) {
    const pause = word.start - end;
    if (pause > maxPause) {
      ranges.push([start, end + keepPause / 2]);
      start = word.start - keepPause / 2;
    }
    end = word.end;
  }
  ranges.push([start, end + pad]);
  return mergeRanges(ranges);
}

/**
 * Keeps only `ranges` (timeline seconds) of a clip: it is split at every
 * range edge and the pieces outside are deleted. On the main track the rest
 * closes up behind it. Returns the kept pieces, left to right.
 */
export function keepRanges(
  project: EditorProject,
  ref: ElementRef,
  ranges: readonly Range[],
): { project: EditorProject; kept: ElementRef[] } {
  const found = findElement(project, ref);
  if (!found) return { project, kept: [] };
  const start = secondsOf(found.element.startTime);
  const end = start + secondsOf(found.element.duration);
  const wanted = mergeRanges(ranges.map(([a, b]) => [Math.max(start, a), Math.min(end, b)] as Range)).filter(
    ([a, b]) => b - a >= MIN_CLIP_SECONDS,
  );
  if (!wanted.length) return { project: deleteElement(project, ref), kept: [] };
  const edges = [...new Set(wanted.flat())]
    .filter((time) => time - start >= MIN_CLIP_SECONDS && end - time >= MIN_CLIP_SECONDS)
    .sort((a, b) => b - a);
  // Split from the right so the original clip stays the leftmost piece.
  let next = project;
  const pieces: { ref: ElementRef; from: number }[] = [];
  for (const edge of edges) {
    const split = splitElement(next, ref, edge);
    if (split.ref.elementId === ref.elementId) continue;
    next = split.project;
    pieces.unshift({ ref: split.ref, from: edge });
  }
  pieces.unshift({ ref, from: start });
  const kept: ElementRef[] = [];
  const middle = (index: number) => {
    const to = index + 1 < pieces.length ? pieces[index + 1].from : end;
    return (pieces[index].from + to) / 2;
  };
  pieces.forEach((piece, index) => {
    const at = middle(index);
    if (wanted.some(([a, b]) => at > a && at < b)) kept.push(piece.ref);
  });
  for (const piece of pieces) if (!kept.includes(piece.ref)) next = deleteElement(next, piece.ref);
  return { project: next, kept };
}

/** Beats of a grid (`period` seconds, first beat at `phase`) at or after `time`. */
function beatAtOrAfter(time: number, period: number, phase: number): number {
  return phase + Math.ceil((time - phase - 1e-6) / period) * period;
}

/**
 * Moves each cut between main-track clips onto the nearest later beat of the
 * grid (every `beatsPerCut` beats), from left to right. A clip whose source
 * runs out before that beat cuts on the beat before; the last clip keeps its length.
 */
export function alignToBeats(
  project: EditorProject,
  period: number,
  phase = 0,
  beatsPerCut = 1,
): EditorProject {
  if (!(period > 0)) return project;
  const step = period * Math.max(1, Math.round(beatsPerCut));
  let next = project;
  const ids = next.tracks.main.elements.map((element) => element.id);
  for (let index = 0; index < ids.length - 1; index++) {
    const main = [...next.tracks.main.elements].sort((a, b) => a.startTime - b.startTime);
    const element = main.find((item) => item.id === ids[index]);
    if (!element) continue;
    const following = main[main.indexOf(element) + 1];
    const overlap = secondsOf(overlapTicks(element, following));
    const start = secondsOf(element.startTime);
    const cut = secondsOf(element.startTime + element.duration) - overlap;
    const earliest = start + MIN_CLIP_SECONDS + 0.4;
    const ref = { trackId: MAIN_TRACK_ID, elementId: element.id };
    const nearest = beatAtOrAfter(Math.max(earliest, cut - step / 2), step, phase);
    // A clip whose source ends before that beat cuts on the beat before instead.
    for (const beat of [nearest, nearest - step]) {
      if (beat < earliest) break;
      const trimmed = trimElement(next, ref, 'end', beat + overlap);
      const placed = findElement(trimmed, ref)?.element;
      if (placed && Math.abs(secondsOf(placed.startTime + placed.duration) - overlap - beat) < 1e-3) {
        next = trimmed;
        break;
      }
    }
  }
  return next;
}
