import { describe, expect, it } from 'vitest';
import cases from '../../../../tests/fixtures/timing_lint/cases.json';
import {
  LINT_MAX_CPS,
  LINT_MAX_CPS_NO_SPACE,
  estimateTimingDrift,
  lintSegments,
  readingSpeed,
} from './timeline';

const seg = (id, start, end, extra = {}) => ({ id, start, end, text: 'hello there', ...extra });
const codes = (issues, id) => (issues.get(String(id)) || []).map((issue) => issue.code);

describe('lintSegments', () => {
  it('passes a clean track', () => {
    expect(lintSegments([seg(1, 0, 2), seg(2, 2.5, 5)], { duration: 10 }).size).toBe(0);
  });

  it('flags overlap, too short, too long and past-the-end lines', () => {
    const issues = lintSegments([seg(1, 0, 2), seg(2, 1.5, 2.1), seg(3, 3, 13), seg(4, 19, 21)], {
      duration: 20,
    });
    expect(codes(issues, 1)).toEqual(['overlap']);
    expect(codes(issues, 2)).toEqual(['overlap', 'too_short']);
    expect(codes(issues, 3)).toEqual(['too_long']);
    expect(codes(issues, 4)).toEqual(['out_of_range']);
    expect(issues.get('2')[1].value).toBe(0.6);
  });

  it('measures reading speed per character, with a lower ceiling for no-space scripts', () => {
    expect(readingSpeed('abc def', 1)).toEqual({ cps: 6, limit: LINT_MAX_CPS });
    expect(readingSpeed('你好世界', 1).limit).toBe(LINT_MAX_CPS_NO_SPACE);
    const fast = 'x'.repeat(50);
    expect(codes(lintSegments([seg(1, 0, 2, { text: fast })]), 1)).toEqual(['cps_high']);
    expect(lintSegments([seg(1, 0, 3, { text: fast })]).size).toBe(0);
  });

  it('flags dubbed speech measured far from the subtitle start', () => {
    const issues = lintSegments([
      seg(1, 2, 4, { qc_measured_start: 2.9 }),
      seg(2, 5, 7, { qc_measured_start: 5.2 }),
    ]);
    expect(codes(issues, 1)).toEqual(['qc_offset']);
    expect(issues.has('2')).toBe(false);
  });
});

// Irregular speech: onsets with uneven gaps so no shifted copy lines up by chance.
const GAPS = [2.3, 4.1, 3.2, 5.7, 2.9, 3.8, 6.1, 2.6, 4.4, 3.3, 5.1, 2.8, 4.9, 3.6, 6.4, 3.1];
const speechOnsets = (count = 40) => {
  const out = [];
  let t = 1;
  for (let i = 0; i < count; i += 1) {
    out.push(+t.toFixed(3));
    t += GAPS[i % GAPS.length] + (i % 7) * 0.13;
  }
  return out;
};
const linesFor = (onsets, map) => onsets.map((onset, i) => seg(i, map(onset), map(onset) + 1.8));

describe('estimateTimingDrift', () => {
  it('stays quiet when lines already start on speech', () => {
    const onsets = speechOnsets();
    expect(
      estimateTimingDrift(
        linesFor(onsets, (t) => t),
        onsets,
      ),
    ).toBeNull();
  });

  it('finds a constant offset, including one wider than a pairing window', () => {
    const onsets = speechOnsets();
    const early = estimateTimingDrift(
      linesFor(onsets, (t) => t - 3),
      onsets,
    );
    expect(early).toMatchObject({ kind: 'offset', scale: 1 });
    expect(early.offset).toBeCloseTo(3, 1);
    const late = estimateTimingDrift(
      linesFor(onsets, (t) => t + 0.8),
      onsets,
    );
    expect(late.offset).toBeCloseTo(-0.8, 1);
  });

  it('finds frame-rate drift (25 fps cues on a 23.976 fps video)', () => {
    const onsets = speechOnsets();
    const ratio = 23.976 / 25;
    const drift = estimateTimingDrift(
      linesFor(onsets, (t) => t * ratio),
      onsets,
    );
    expect(drift.kind).toBe('scale');
    expect(drift.scale).toBeCloseTo(1 / ratio, 3);
    const fixed = linesFor(onsets, (t) => t * ratio).map(
      (s) => drift.scale * s.start + drift.offset,
    );
    fixed.forEach((start, i) => expect(Math.abs(start - onsets[i])).toBeLessThan(0.1));
  });

  it('refuses to guess from too little or unrelated evidence', () => {
    const onsets = speechOnsets();
    expect(
      estimateTimingDrift(
        linesFor(onsets.slice(0, 4), (t) => t - 3),
        onsets,
      ),
    ).toBeNull();
    const unrelated = Array.from({ length: 30 }, (_, i) => seg(i, i * 7.77 + 0.4, i * 7.77 + 2));
    expect(estimateTimingDrift(unrelated, onsets)).toBeNull();
    expect(
      estimateTimingDrift(
        linesFor(onsets, (t) => t - 3),
        [],
      ),
    ).toBeNull();
  });
});

// Same cases the backend twin (backend/services/timing_lint.py) is tested on.
describe('lintSegments shared fixture', () => {
  it.each(cases.map((c) => [c.name, c]))('%s', (_name, c) => {
    const issues = lintSegments(c.segments, { duration: c.duration });
    const actual = Object.fromEntries(
      [...issues].map(([id, list]) => [id, list.map((issue) => issue.code)]),
    );
    expect(actual).toEqual(c.expected);
  });
});
