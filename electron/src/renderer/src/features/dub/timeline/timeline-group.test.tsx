import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { requestPlaybackSeek } from '@/lib/audio/playback-clock';
import { deleteDubSegments, moveDubSegmentsBy, setDubSegmentsLocked } from '../dub-session';
import type { DubSegment } from '../dub-session';
import { TimelineWorkspace } from './timeline-workspace';
import { groupMoveBounds, resetTimelineView, timelineView } from './timeline-view';

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('../dub-session', () => ({
  addDubSegmentAt: vi.fn(),
  deleteDubSegment: vi.fn(),
  deleteDubSegments: vi.fn(),
  moveDubSegmentsBy: vi.fn(),
  moveResizeDubSegment: vi.fn(),
  setDubSegmentsLocked: vi.fn(),
  shiftScaleDubSegments: vi.fn(),
  splitDubSegmentAtTime: vi.fn(),
}));
vi.mock('@/lib/audio/playback-clock', () => ({
  usePlaybackClock: () => ({ duration: 20, time: 0, paused: true }),
  requestPlaybackPause: vi.fn(),
  requestPlaybackRange: vi.fn(),
  requestPlaybackSeek: vi.fn(),
  requestPlaybackToggle: vi.fn(),
}));

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
});
afterEach(() => {
  cleanup();
  resetTimelineView();
  vi.clearAllMocks();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const line = (id: string, start: number, end: number, locked?: boolean): DubSegment => ({
  id,
  start,
  end,
  text: id,
  text_original: id,
  locked,
});
const segments = [line('a', 1, 2), line('b', 3, 4), line('c', 5, 6), line('d', 9, 10)];

function Harness({ list }: { list: DubSegment[] }) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  return (
    <TimelineWorkspace
      segments={list}
      disabled={false}
      mediaDuration={20}
      selectedId={selectedId}
      onSelect={setSelectedId}
    />
  );
}

const setup = (list = segments) => {
  render(<Harness list={list} />);
  act(() => timelineView.setState((view) => ({ ...view, pxPerSec: 100 })));
  const track = screen.getByRole('listbox');
  vi.spyOn(track, 'getBoundingClientRect').mockReturnValue({ left: 0 } as DOMRect);
  return track;
};
const box = (id: string) => document.querySelector<HTMLElement>(`[data-timeline-segment="${id}"]`)!;
const grouped = () =>
  [...document.querySelectorAll<HTMLElement>('[data-grouped]')].map(
    (element) => element.dataset.timelineSegment,
  );

it('selects the lines a Shift+drag box covers, and a plain click clears them', () => {
  const track = setup();
  expect(track.getAttribute('aria-multiselectable')).toBe('true');
  fireEvent.pointerDown(track, { button: 0, pointerId: 1, clientX: 150, shiftKey: true });
  fireEvent.pointerMove(track, { pointerId: 1, clientX: 550 });
  expect(document.querySelector('[data-timeline-ghost="marquee"]')).not.toBeNull();
  fireEvent.pointerUp(track, { pointerId: 1, clientX: 550 });
  expect(grouped()).toEqual(['a', 'b', 'c']);
  expect(box('b').getAttribute('aria-selected')).toBe('true');
  expect(screen.getByRole('status').dataset.groupCount).toBe('3');

  fireEvent.pointerDown(track, { button: 0, pointerId: 2, clientX: 750 });
  fireEvent.pointerUp(track, { pointerId: 2, clientX: 750 });
  expect(grouped()).toEqual([]);
  expect(requestPlaybackSeek).toHaveBeenCalledWith('dub-preview', 7.5);
});

const press = (id: string, modifiers: Record<string, boolean>) => {
  fireEvent.pointerDown(box(id), { button: 0, pointerId: 1, ...modifiers });
  fireEvent.pointerUp(box(id), { pointerId: 1, ...modifiers });
  fireEvent.click(box(id), modifiers);
};

it('builds a group with Ctrl/Cmd+click, Shift+click and Shift+arrows', () => {
  setup();
  fireEvent.click(box('a'));
  press('c', { ctrlKey: true });
  expect(grouped()).toEqual(['a', 'c']);
  // Removing the selected line moves the selection to one still picked.
  press('a', { metaKey: true });
  expect(grouped()).toEqual(['c']);
  expect(box('a').getAttribute('aria-selected')).toBe('false');
  expect(box('c').getAttribute('aria-selected')).toBe('true');
  // Shift+click spans from the selected line; a click with Shift keeps it.
  press('a', { shiftKey: true });
  expect(grouped()).toEqual(['a', 'b', 'c']);
  // The anchor stays on c, so the next span replaces the last one.
  press('d', { shiftKey: true });
  expect(grouped()).toEqual(['c', 'd']);
  fireEvent.keyDown(box('d'), { key: 'Escape' });
  expect(grouped()).toEqual([]);
  fireEvent.keyDown(box('b'), { key: 'ArrowRight', shiftKey: true });
  fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight', shiftKey: true });
  expect(grouped()).toEqual(['b', 'c', 'd']);
  expect(document.activeElement).toBe(box('d'));
  fireEvent.keyDown(box('d'), { key: 'Escape' });
  fireEvent.keyDown(box('d'), { key: 'Escape' });
  expect(grouped()).toEqual([]);
});

it('drags the whole group, stopping at the first line that does not move', () => {
  setup();
  fireEvent.click(box('a'));
  press('b', { shiftKey: true });
  // Drag b (and a) 5 s right: c at 5 s stops the group after 1 s.
  fireEvent.pointerDown(box('b'), { button: 0, pointerId: 2, clientX: 350 });
  fireEvent.pointerMove(box('b'), { pointerId: 2, clientX: 850 });
  expect(box('a').style.left).toBe('200px');
  expect(box('b').style.left).toBe('400px');
  fireEvent.pointerUp(box('b'), { pointerId: 2, clientX: 850 });
  expect(moveDubSegmentsBy).toHaveBeenCalledWith(new Set(['a', 'b']), 1, 20);
});

it('deletes and locks the group as a whole', () => {
  setup([...segments.slice(0, 3), line('d', 9, 10, true)]);
  fireEvent.click(box('b'));
  press('d', { shiftKey: true });
  fireEvent.click(screen.getByRole('button', { name: 'segmentEditing.lock' }));
  expect(setDubSegmentsLocked).toHaveBeenCalledWith(new Set(['b', 'c', 'd']), true);
  fireEvent.keyDown(box('c'), { key: 'Delete' });
  // The locked line stays.
  expect(deleteDubSegments).toHaveBeenCalledWith(new Set(['b', 'c']));
});

it('bounds a group move by the lines around it, unless overlap is allowed', () => {
  const ids = new Set(['b', 'c']);
  expect(groupMoveBounds(segments, ids, 20)).toEqual({ min: -1, max: 3 });
  expect(groupMoveBounds(segments, ids, 20, true)).toEqual({ min: -3, max: 14 });
  // A locked member stays put and so blocks its neighbour.
  expect(groupMoveBounds([line('b', 3, 4), line('c', 5, 6, true)], ids, 20)).toEqual({
    min: -3,
    max: 1,
  });
  // An existing overlap is not pushed apart: the range still holds 0.
  expect(groupMoveBounds([line('a', 1, 3.5), line('b', 3, 4)], new Set(['b']), 20)).toEqual({
    min: 0,
    max: 16,
  });
  expect(groupMoveBounds(segments, new Set(), 20)).toEqual({ min: 0, max: 0 });
});
