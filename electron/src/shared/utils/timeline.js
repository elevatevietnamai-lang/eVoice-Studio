/**
 * timeline.js — pure math/state helpers for the dub timeline segment editor
 * (#280, item 3). Everything here is DOM-free and unit-tested — except the
 * region palette below, which reads `--chrome-bg` off the document root (with
 * a non-DOM fallback) so the box colors can be pre-blended in JS (#963).
 * SegmentTrack only does rendering + pointer/keyboard plumbing on top.
 *
 * All times are seconds (float), all pixels are CSS px.
 */

// Minimum slot a segment may be resized down to. Matches the backend's
// MIN_SEG_DUR_S in services/onset_align.py.
export const MIN_SEG_DUR = 0.3;
// Alt-drag may push past the hard non-overlap clamp by at most this much.
// The backend mix loop sums placements, so a small overlap is audibly safe.
export const MAX_OVERLAP = 0.2;
// Snap radius in *pixels* — converted to seconds via pxPerSec at call sites.
export const SNAP_PX = 8;
// Below this zoom the integer-second grid joins the snap candidates.
const GRID_SNAP_MAX_PX_PER_SEC = 40;

// Segment box palette — was WaveformTimeline's region palette; lives here so
// both the track and any legend can share it without circular imports.
//
// FULLY OPAQUE by design (#373): these used to be `rgba(…, 0.45)` and relied
// on alpha compositing over the panel behind the track — and on some Windows
// GPU/WebView2 drivers, semi-transparent paints on the (formerly
// transform-animated) lane flashed invisible during playback. Each entry
// pre-blends the same 45% tint against the surface behind the lane
// (`--chrome-bg`, the .studio-panel background), computing the identical
// pixels (0.45·tint + 0.55·bg) with zero alpha.
//
// PRE-BLENDED IN JS by design (#963): #951 did the blend with
// `color-mix(in srgb, …)` inside the inline style — but WebView2/Chromium
// < 111 has no color-mix, the CSSOM rejects the whole `background`
// assignment, and .seg-track__box declares no background of its own, so the
// boxes rendered fully transparent on pinned/enterprise WebView2 runtimes.
// The blend now happens here in JS and the inline style receives a literal
// `rgb(r, g, b)` every engine can parse. Theme-awareness is preserved by
// re-reading `--chrome-bg` when [data-theme] changes on the document root
// (the seam App.jsx uses to switch themes). Do NOT reintroduce alpha OR any
// engine-dependent CSS function here; guarded by timeline.test.js +
// SegmentTrack.test.jsx.
const REGION_TINTS = [
  [211, 134, 155],
  [131, 165, 152],
  [184, 187, 38],
  [250, 189, 47],
  [142, 192, 124],
  [254, 128, 25],
  [104, 157, 106],
];

// Gruvbox Dark `--chrome-bg` (#0f1011) — the :root default in index.css.
// Used when the variable is unreadable (non-DOM test runner, CSS not loaded).
const FALLBACK_CHROME_BG = [15, 16, 17];

/** Parse a CSS color literal (#rgb, #rrggbb, rgb()/rgba()) → [r,g,b] | null. */
function parseCssColor(raw) {
  if (typeof raw !== 'string') return null;
  const s = raw.trim();
  let m = /^#([0-9a-f]{3})$/i.exec(s);
  if (m) return [...m[1]].map((c) => parseInt(c + c, 16));
  m = /^#([0-9a-f]{6})$/i.exec(s);
  if (m) return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16));
  m = /^rgba?\(\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})\s*(?:[,/][^)]*)?\)$/i.exec(s);
  if (m) return [+m[1], +m[2], +m[3]];
  return null;
}

/** Blend a 45% tint over an opaque background — same math as
 *  `color-mix(in srgb, tint 45%, bg)`, emitted as a literal rgb() string. */
export function blendRegionColor(tint, bg) {
  const [r, g, b] = tint.map((c, i) => Math.round(0.45 * c + 0.55 * bg[i]));
  return `rgb(${r}, ${g}, ${b})`;
}

function readChromeBg() {
  try {
    const raw = getComputedStyle(document.documentElement).getPropertyValue('--chrome-bg');
    return parseCssColor(raw) ?? FALLBACK_CHROME_BG;
  } catch {
    return FALLBACK_CHROME_BG; // SSR / non-DOM test runner
  }
}

function blendPalette() {
  const bg = readChromeBg();
  return REGION_TINTS.map((tint) => blendRegionColor(tint, bg));
}

/**
 * REGION_COLORS — the current palette as literal `rgb(r, g, b)` strings.
 * Live ESM binding: re-assigned (never mutated in place) when the theme
 * changes, so `getRegionColors()` is a stable-reference snapshot fit for
 * useSyncExternalStore, while plain `REGION_COLORS[i]` reads stay correct.
 */
export let REGION_COLORS = blendPalette();

const regionColorListeners = new Set();

/** Snapshot accessor for useSyncExternalStore — new array identity per re-blend. */
export function getRegionColors() {
  return REGION_COLORS;
}

/** Subscribe to palette re-blends (theme changes). Returns unsubscribe. */
export function subscribeRegionColors(cb) {
  regionColorListeners.add(cb);
  return () => regionColorListeners.delete(cb);
}

function refreshRegionColors() {
  const next = blendPalette();
  if (next.every((c, i) => c === REGION_COLORS[i])) return;
  REGION_COLORS = next;
  for (const cb of regionColorListeners) cb();
}

// Theme seam: App.jsx switches themes by setting/removing [data-theme] on
// <html> (index.css scopes every theme's --chrome-bg to that attribute), so
// observing it is exactly "re-read on theme change".
if (typeof document !== 'undefined' && typeof MutationObserver !== 'undefined') {
  new MutationObserver(refreshRegionColors).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme'],
  });
}

/**
 * visibleSegmentRange — windowing for the virtualized track.
 *
 * Binary search over segments sorted by `start` for the index window
 * covering [viewStart, viewEnd] (+ buffer). Returns [lo, hi) — render
 * segments.slice(lo, hi). Tolerates the ≤MAX_OVERLAP overlaps the editor
 * allows by walking `lo` back while the previous segment still reaches
 * into view.
 */
export function visibleSegmentRange(segments, viewStart, viewEnd, bufferS = 2) {
  const n = segments.length;
  if (!n) return [0, 0];
  const t0 = viewStart - bufferS;
  const t1 = viewEnd + bufferS;

  // lo: first segment whose end could reach t0 — lower_bound on start >= t0,
  // then step back over any segments that start earlier but end inside view.
  let a = 0,
    b = n;
  while (a < b) {
    const mid = (a + b) >> 1;
    if (segments[mid].start < t0) a = mid + 1;
    else b = mid;
  }
  let lo = a;
  while (lo > 0 && segments[lo - 1].end > t0) lo -= 1;

  // hi: first segment that starts after t1 (upper_bound on start > t1).
  a = lo;
  b = n;
  while (a < b) {
    const mid = (a + b) >> 1;
    if (segments[mid].start <= t1) a = mid + 1;
    else b = mid;
  }
  return [lo, a];
}

/**
 * snapTime — pure snap: nearest candidate within thresholdS wins.
 * Ties resolve to the earliest candidate so behaviour is deterministic.
 * Returns { time, candidate } — candidate === null means "no snap".
 */
export function snapTime(t, candidates, thresholdS) {
  let best = null;
  let bestDist = Infinity;
  for (const c of candidates) {
    if (!Number.isFinite(c)) continue;
    const d = Math.abs(c - t);
    if (d <= thresholdS && (d < bestDist || (d === bestDist && best !== null && c < best))) {
      best = c;
      bestDist = d;
    }
  }
  return best === null ? { time: t, candidate: null } : { time: best, candidate: best };
}

/**
 * snapCandidates — the candidate set for a drag, per the editor spec:
 * onsets + adjacent segment edges + playhead + (at low zoom) the
 * integer-second grid around t.
 */
export function snapCandidates({ onsets = [], prevEnd, nextStart, playhead, pxPerSec, t }) {
  const out = [];
  for (const o of onsets) out.push(o);
  if (Number.isFinite(prevEnd)) out.push(prevEnd);
  if (Number.isFinite(nextStart)) out.push(nextStart);
  if (Number.isFinite(playhead)) out.push(playhead);
  if (pxPerSec > 0 && pxPerSec < GRID_SNAP_MAX_PX_PER_SEC && Number.isFinite(t)) {
    out.push(Math.floor(t), Math.ceil(t));
  }
  return out;
}

/**
 * clampSegmentEdit — enforce the overlap/ordering rules on a proposed edit.
 *
 * mode: 'start' | 'end' | 'move'
 * Default = hard non-overlap: edges clamp exactly at the neighbour's
 * boundary (segments may touch, never cross). With allowOverlap (Alt held)
 * the edge may push up to MAX_OVERLAP past the neighbour. Reordering past a
 * neighbour is never possible. Resizes preserve MIN_SEG_DUR against the
 * opposite edge; moves preserve duration.
 */
export function clampSegmentEdit(segments, index, mode, proposed, opts = {}) {
  const { allowOverlap = false, duration = Infinity } = opts;
  const seg = segments[index];
  const prev = index > 0 ? segments[index - 1] : null;
  const next = index < segments.length - 1 ? segments[index + 1] : null;
  const give = allowOverlap ? MAX_OVERLAP : 0;
  const minStart = Math.max(0, prev ? prev.end - give : 0);
  const maxEnd = Math.min(duration, next ? next.start + give : duration);

  let start;
  let end;
  if (mode === 'move') {
    const dur = seg.end - seg.start;
    start = Math.max(minStart, Math.min(proposed.start, maxEnd - dur));
    // Degenerate squeeze (neighbours closer than the segment is long):
    // pin to the lower bound rather than producing start > end games.
    if (start < minStart) start = minStart;
    end = start + dur;
  } else if (mode === 'start') {
    start = Math.min(Math.max(proposed.start, minStart), seg.end - MIN_SEG_DUR);
    end = seg.end;
  } else {
    end = Math.max(Math.min(proposed.end, maxEnd), seg.start + MIN_SEG_DUR);
    start = seg.start;
  }
  return { start: +start.toFixed(3), end: +end.toFixed(3) };
}

/**
 * commitMoveResize — produce the updated segment object for a finished
 * move/resize gesture, with FINGERPRINT PARITY against utils/segments.js'
 * segmentGenInputs():
 *
 *  - A pure MOVE (duration preserved) touches ONLY start/end. Neither field
 *    is a generation input, so the segment stays cache-fresh.
 *  - Start/end round to milliseconds, matching clampSegmentEdit and SRT
 *    import. Rounding both edges to hundredths snapped the unedited edge
 *    and could turn a move of 1.234-3.456 into a resize at 1.23-3.46.
 *  - A RESIZE recomputes speed exactly like the old Regions handler:
 *    speed = +(original_duration / newDuration).toFixed(2), persisting the
 *    very first original_duration so successive drags compound correctly.
 *  - If a resize lands back at speed === 1.0 the `speed` key is DELETED
 *    instead of stored: the backend's _canon_value hashes a missing field
 *    as "" but 1.0 as 1.0, so storing the literal would wrongly mark a
 *    never-speed-adjusted segment stale.
 */
export function commitMoveResize(seg, { start, end }) {
  const newStart = +start.toFixed(3);
  const newEnd = +end.toFixed(3);
  const oldDur = seg.end - seg.start;
  const newDur = newEnd - newStart;
  // Classify the gesture before rounding: sub-millisecond imported edges can round differently.
  const isMove = Math.abs(end - start - oldDur) < 0.0005;
  if (isMove) {
    return { ...seg, start: newStart, end: newEnd };
  }
  const origDur = seg.original_duration || oldDur;
  const newSpeed = newDur > 0 ? +(origDur / newDur).toFixed(2) : 1.0;
  const next = { ...seg, start: newStart, end: newEnd, original_duration: origDur };
  if (newSpeed === 1) {
    delete next.speed;
  } else {
    next.speed = newSpeed;
  }
  return next;
}

/**
 * detectOverlaps — Set of String(id) for every segment that overlaps a
 * neighbour (start-sorted sweep; tiny epsilon so touching edges don't flag).
 */
export function detectOverlaps(segments, epsilon = 1e-6) {
  const flagged = new Set();
  if (segments.length < 2) return flagged;
  const sorted = [...segments].sort((x, y) => x.start - y.start || x.end - y.end);
  let active = [];
  for (const cur of sorted) {
    active = active.filter((previous) => previous.end > cur.start + epsilon);
    for (const previous of active) {
      flagged.add(String(previous.id));
      flagged.add(String(cur.id));
    }
    active.push(cur);
  }
  return flagged;
}

/** nearestOnset — closest onset to t, or null when none exist. */
export function nearestOnset(t, onsets) {
  let best = null;
  let bestDist = Infinity;
  for (const o of onsets) {
    const d = Math.abs(o - t);
    if (d < bestDist) {
      best = o;
      bestDist = d;
    }
  }
  return best;
}

// ── Timing lint ("sub nhảy" detection) ───────────────────────────────────────
// Thresholds mirror backend/services/timing_rules.py; tests/test_timing_rules_parity.py
// fails when the two drift apart.
export const LINT_MIN_DUR = 0.7;
export const LINT_MAX_DUR = 9.0;
export const LINT_MAX_CPS = 20;
export const LINT_MAX_CPS_NO_SPACE = 11;
export const LINT_QC_OFFSET = 0.5;
export const DRIFT_MIN_PAIRS = 6;
export const DRIFT_MIN_MATCHED = 0.4;
export const DRIFT_OFFSET_MIN = 0.3;
export const DRIFT_SCALE_TOL = 0.002;
export const DRIFT_MAX_RESIDUAL = 0.25;

// Scripts written without spaces (same set as backend/services/dub_qc.py):
// their reading speed is counted per character at a lower ceiling.
const NO_SPACE_CHAR =
  /[\u3005-\u3007\u303b\u3041-\u3096\u3099-\u309f\u30a1-\u30fa\u30fc-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uff66-\uff9f\u0e01-\u0e3a\u0e40-\u0e4e\u0e81-\u0ece\u1000-\u103f\u1780-\u17d3]/u;
const LETTER = /[\p{L}\p{N}]/u;

/** Readable characters per second and the ceiling that applies to the text. */
export function readingSpeed(text, seconds) {
  const chars = [...String(text || '')].filter((c) => LETTER.test(c));
  if (!chars.length || !(seconds > 0)) return { cps: 0, limit: LINT_MAX_CPS };
  const noSpace = chars.filter((c) => NO_SPACE_CHAR.test(c)).length;
  const limit = noSpace * 2 > chars.length ? LINT_MAX_CPS_NO_SPACE : LINT_MAX_CPS;
  return { cps: chars.length / seconds, limit };
}

/**
 * lintSegments — timing problems per segment, keyed by String(id).
 * Each issue is { code, severity: 'error' | 'warn', value? }. Pure and
 * advisory: nothing here changes a segment.
 */
export function lintSegments(segments, { duration = Infinity } = {}) {
  const issues = new Map();
  const add = (id, issue) => {
    const key = String(id);
    if (!issues.has(key)) issues.set(key, []);
    issues.get(key).push(issue);
  };
  for (const id of detectOverlaps(segments)) add(id, { code: 'overlap', severity: 'error' });
  for (const segment of segments) {
    const length = segment.end - segment.start;
    if (Number.isFinite(duration) && segment.end > duration + 0.05)
      add(segment.id, { code: 'out_of_range', severity: 'error' });
    if (length < LINT_MIN_DUR)
      add(segment.id, { code: 'too_short', severity: 'warn', value: +length.toFixed(2) });
    else if (length > LINT_MAX_DUR)
      add(segment.id, { code: 'too_long', severity: 'warn', value: +length.toFixed(1) });
    const { cps, limit } = readingSpeed(segment.text, length);
    if (cps > limit)
      add(segment.id, { code: 'cps_high', severity: 'warn', value: Math.round(cps) });
    const measured = segment.qc_measured_start;
    if (Number.isFinite(measured) && Math.abs(measured - segment.start) > LINT_QC_OFFSET)
      add(segment.id, {
        code: 'qc_offset',
        severity: 'warn',
        value: +Math.abs(measured - segment.start).toFixed(1),
      });
  }
  return issues;
}

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

// Frame-rate conversions a mistimed .srt typically carries (target/source).
const FPS_SCALES = [
  1,
  25 / 23.976,
  23.976 / 25,
  24 / 23.976,
  23.976 / 24,
  25 / 24,
  24 / 25,
  30 / 29.97,
  29.97 / 30,
  30 / 25,
  25 / 30,
];
const DRIFT_SEARCH_S = 8;
const DRIFT_SEARCH_STEP = 0.1;
const DRIFT_HIT_S = 0.25;

const lowerBound = (values, t) => {
  let a = 0;
  let b = values.length;
  while (a < b) {
    const mid = (a + b) >> 1;
    if (values[mid] < t) a = mid + 1;
    else b = mid;
  }
  return a;
};
const nearestSorted = (values, t) => {
  const i = lowerBound(values, t);
  const before = i > 0 ? values[i - 1] : -Infinity;
  const after = i < values.length ? values[i] : Infinity;
  return t - before <= after - t ? before : after;
};

/**
 * estimateTimingDrift — does the whole subtitle track sit off the speech?
 *
 * Grid-searches onset ≈ scale·start + offset over common frame-rate scales
 * and ±DRIFT_SEARCH_S offsets, scoring how many segment starts land on a
 * speech onset. The winner must clearly beat the as-is timing; it is then
 * refined on its own pairs with a Theil–Sen fit (median of pairwise slopes),
 * which shrugs off stray wrong pairings. Returns
 * { kind: 'offset' | 'scale', scale, offset, matched } or null when the
 * timing already fits or the evidence is too thin. `kind: 'scale'` is the
 * frame-rate class (a 25 fps .srt on a 23.976 fps video drifts ~4 %).
 * Only meaningful on onsets from the separated vocals track.
 */
export function estimateTimingDrift(segments, onsets) {
  if (segments.length < DRIFT_MIN_PAIRS || !onsets.length) return null;
  const sortedOnsets = [...onsets].sort((a, b) => a - b);
  const step = Math.max(1, Math.ceil(segments.length / 300));
  const starts = segments.filter((_, index) => index % step === 0).map((s) => s.start);
  const hits = (scale, offset) => {
    let count = 0;
    for (const start of starts) {
      const t = scale * start + offset;
      if (Math.abs(nearestSorted(sortedOnsets, t) - t) <= DRIFT_HIT_S) count += 1;
    }
    return count;
  };
  const asIs = hits(1, 0);
  let best = { scale: 1, offset: 0, count: asIs };
  const steps = Math.round(DRIFT_SEARCH_S / DRIFT_SEARCH_STEP);
  for (const scale of FPS_SCALES)
    for (let k = -steps; k <= steps; k += 1) {
      const offset = k * DRIFT_SEARCH_STEP;
      const count = hits(scale, offset);
      if (count > best.count) best = { scale, offset, count };
    }
  if (best.count < starts.length * DRIFT_MIN_MATCHED || best.count < asIs * 1.5 + 3) return null;

  const pairs = [];
  for (const segment of segments) {
    const t = best.scale * segment.start + best.offset;
    const onset = nearestSorted(sortedOnsets, t);
    if (Math.abs(onset - t) <= DRIFT_HIT_S * 2) pairs.push([segment.start, onset]);
  }
  if (pairs.length < DRIFT_MIN_PAIRS) return null;
  const sampleStep = Math.max(1, Math.ceil(pairs.length / 200));
  const sample = pairs.filter((_, index) => index % sampleStep === 0);
  const slopes = [];
  for (let i = 0; i < sample.length; i += 1)
    for (let j = i + 1; j < sample.length; j += 1) {
      const dx = sample[j][0] - sample[i][0];
      if (dx > 1) slopes.push((sample[j][1] - sample[i][1]) / dx);
    }
  let scale = slopes.length ? median(slopes) : best.scale;
  if (Math.abs(scale - 1) < DRIFT_SCALE_TOL) scale = 1;
  const offset = median(pairs.map(([x, y]) => y - scale * x));
  const residual = median(pairs.map(([x, y]) => Math.abs(y - (scale * x + offset))));
  if (residual > DRIFT_MAX_RESIDUAL) return null;
  const result = { scale: +scale.toFixed(5), offset: +offset.toFixed(3), matched: pairs.length };
  if (scale !== 1) {
    const span = pairs[pairs.length - 1][0] - pairs[0][0];
    return Math.abs(scale - 1) * span >= DRIFT_OFFSET_MIN ? { kind: 'scale', ...result } : null;
  }
  return Math.abs(offset) >= DRIFT_OFFSET_MIN ? { kind: 'offset', ...result } : null;
}
