import { beforeEach, expect, it } from 'vitest';
import {
  addDubSegmentAt,
  clearDubEditHistory,
  dubSession,
  moveDubSegmentsBy,
  moveResizeDubSegment,
  setDubSegmentsLocked,
  shiftScaleDubSegments,
  splitDubSegmentAtTime,
  undoDubEdit,
  useDubEditHistory,
} from './dub-session';
import type { DubSegment } from './dub-session';

void useDubEditHistory;

const load = (segments: DubSegment[]) => {
  dubSession.setState((current) => ({ ...current, phase: 'editing', recovery: null, segments }));
  clearDubEditHistory();
};
const ids = () => dubSession.state.segments.map((segment) => segment.id);

beforeEach(() =>
  load([
    {
      id: 'a',
      start: 1,
      end: 3,
      text: 'one two three four',
      text_original: 'one two three four',
      speaker_id: 'S1',
      profile_id: 'p1',
      target_lang: 'vi',
    },
    { id: 'b', start: 6, end: 8, text: 'five', text_original: 'five', speaker_id: 'S2' },
  ]),
);

it('adds a line where it falls in time, inheriting the line before it', () => {
  const id = addDubSegmentAt(3.5, 5);
  expect(ids()).toEqual(['a', id, 'b']);
  expect(dubSession.state.segments[1]).toMatchObject({
    start: 3.5,
    end: 5,
    text: '',
    speaker_id: 'S1',
    profile_id: 'p1',
    target_lang: 'vi',
  });
  undoDubEdit();
  expect(ids()).toEqual(['a', 'b']);
});

it('shrinks a new line to the gap and refuses one that does not fit', () => {
  const id = addDubSegmentAt(4, 7);
  expect(dubSession.state.segments.find((segment) => segment.id === id)).toMatchObject({
    start: 4,
    end: 6,
  });
  expect(addDubSegmentAt(1.5, 2.5)).toBeNull();
  // Before the first line it borrows from the line after it.
  const first = addDubSegmentAt(0, 0.8);
  expect(dubSession.state.segments[0]).toMatchObject({ id: first, start: 0, end: 0.8 });
  expect(dubSession.state.segments[0].speaker_id).toBe('S1');
  // Never past the end of the video.
  expect(addDubSegmentAt(8.5, 12, 10)).not.toBeNull();
  expect(dubSession.state.segments.at(-1)).toMatchObject({ start: 8.5, end: 10 });
});

it('splits at a time on the nearest word boundary, in one undo step', () => {
  const second = splitDubSegmentAtTime('a', 2);
  expect(second).toBe('a_b');
  expect(dubSession.state.segments.slice(0, 2)).toMatchObject([
    { id: 'a_a', start: 1, end: 2, text: 'one two' },
    { id: 'a_b', start: 2, end: 3, text: 'three four' },
  ]);
  undoDubEdit();
  expect(ids()).toEqual(['a', 'b']);
});

it('splits a one-word line at the playhead, leaving the second half empty', () => {
  expect(splitDubSegmentAtTime('b', 7)).toBe('b_b');
  expect(dubSession.state.segments.slice(1)).toMatchObject([
    { start: 6, end: 7, text: 'five' },
    { start: 7, end: 8, text: '' },
  ]);
});

it('does not split next to an edge or outside the line', () => {
  expect(splitDubSegmentAtTime('a', 1.1)).toBeNull();
  expect(splitDubSegmentAtTime('a', 2.95)).toBeNull();
  expect(splitDubSegmentAtTime('a', 5)).toBeNull();
  expect(ids()).toEqual(['a', 'b']);
});

it('keeps the voice speed when a resize only changes the slot', () => {
  moveResizeDubSegment('a', { start: 1, end: 4 }, { keepSpeed: true });
  expect(dubSession.state.segments[0]).toMatchObject({ start: 1, end: 4 });
  expect(dubSession.state.segments[0].speed).toBeUndefined();
  moveResizeDubSegment('a', { start: 1, end: 3 });
  expect(dubSession.state.segments[0].speed).toBe(1.5);
});

it('locks lines against moves, splits and re-timing, undoably', () => {
  expect(setDubSegmentsLocked(new Set(['a']), true)).toBe(true);
  expect(setDubSegmentsLocked(new Set(['a']), true)).toBe(false);
  moveResizeDubSegment('a', { start: 2, end: 4 });
  expect(splitDubSegmentAtTime('a', 2)).toBeNull();
  shiftScaleDubSegments(1, 1);
  expect(dubSession.state.segments.map(({ start, end }) => [start, end])).toEqual([
    [1, 3],
    [7, 9],
  ]);
  undoDubEdit();
  undoDubEdit();
  expect(dubSession.state.segments[0].locked).toBeUndefined();
});

it('cuts scripts written without spaces at the time ratio', () => {
  load([{ id: 't', start: 0, end: 4, text: 'กขคงจฉชซ', text_original: 'กขคงจฉชซ' }]);
  splitDubSegmentAtTime('t', 1);
  expect(dubSession.state.segments.map((segment) => segment.text)).toEqual(['กข', 'คงจฉชซ']);
});

it('moves a group of lines by one offset as one undo step, skipping locked ones', () => {
  load([
    { id: 'a', start: 1, end: 2, text: 'a', text_original: 'a' },
    { id: 'b', start: 3, end: 4, text: 'b', text_original: 'b', locked: true },
    {
      id: 'c',
      start: 5,
      end: 6,
      text: 'c',
      text_original: 'c',
      fit_status: { status: 'fits' },
      qc_drift: 0.4,
      agent_generated_lang: 'vi',
    },
  ]);
  expect(moveDubSegmentsBy(new Set(['a', 'b', 'c']), 0.5, 20)).toBe(true);
  expect(dubSession.state.segments.map((s) => [s.id, s.start, s.end])).toEqual([
    ['a', 1.5, 2.5],
    ['b', 3, 4],
    ['c', 5.5, 6.5],
  ]);
  // Same length: the rendered audio still fits; only the QC timing is stale.
  expect(dubSession.state.segments[2]).toMatchObject({ fit_status: { status: 'fits' } });
  expect(dubSession.state.segments[2].qc_drift).toBeUndefined();
  expect(dubSession.state.segments[2].agent_generated_lang).toBeUndefined();
  undoDubEdit();
  expect(dubSession.state.segments.map((s) => s.start)).toEqual([1, 3, 5]);
  // Moved past a neighbour (Alt-drag), the list stays in time order.
  moveDubSegmentsBy(new Set(['a']), 5, 20);
  expect(ids()).toEqual(['b', 'c', 'a']);
  expect(moveDubSegmentsBy(new Set(['a']), 0, 20)).toBe(false);
});
