import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import {
  requestPlaybackPause,
  requestPlaybackSeek,
  requestPlaybackToggle,
} from '@/lib/audio/playback-clock';
import {
  addDubSegmentAt,
  moveResizeDubSegment,
  setDubSegmentsLocked,
  splitDubSegmentAtTime,
} from '../dub-session';
import type { DubSegment } from '../dub-session';
import { TimelineWorkspace } from './timeline-workspace';
import { resetTimelineView, timelineView } from './timeline-view';

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('../dub-session', () => ({
  addDubSegmentAt: vi.fn(() => 'new'),
  deleteDubSegment: vi.fn(),
  moveResizeDubSegment: vi.fn(),
  setDubSegmentsLocked: vi.fn(),
  shiftScaleDubSegments: vi.fn(),
  splitDubSegmentAtTime: vi.fn(() => 'a_b'),
}));
const clock = { duration: 20, time: 1.5, paused: true as boolean | undefined };
vi.mock('@/lib/audio/playback-clock', () => ({
  usePlaybackClock: () => clock,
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
  clock.time = 1.5;
  clock.paused = true;
});
afterEach(() => {
  cleanup();
  resetTimelineView();
  vi.clearAllMocks();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const segments: DubSegment[] = [
  { id: 'a', start: 1, end: 3, text: 'one two', text_original: 'one two' },
  { id: 'b', start: 6, end: 8, text: 'three', text_original: 'three' },
];

const setup = (props: Partial<Parameters<typeof TimelineWorkspace>[0]> = {}) => {
  const onSelect = vi.fn();
  const onEditText = vi.fn();
  render(
    <TimelineWorkspace
      segments={segments}
      disabled={false}
      mediaDuration={20}
      selectedId={null}
      onSelect={onSelect}
      onEditText={onEditText}
      {...props}
    />,
  );
  // 100 px/s so track coordinates read as tenths of a second.
  act(() => timelineView.setState((view) => ({ ...view, pxPerSec: 100 })));
  const track = screen.getByRole('listbox');
  vi.spyOn(track, 'getBoundingClientRect').mockReturnValue({ left: 0 } as DOMRect);
  return { onSelect, onEditText, track };
};

it('adds a line by double-clicking empty track space and opens its text', () => {
  const { onSelect, onEditText, track } = setup();
  fireEvent.doubleClick(track, { clientX: 400 });
  expect(addDubSegmentAt).toHaveBeenCalledWith(4, 6, 20);
  expect(onSelect).toHaveBeenCalledWith('new');
  expect(onEditText).toHaveBeenCalledWith('new');
});

it('draws a new line by dragging on empty space; a plain click seeks', () => {
  const { track } = setup();
  fireEvent.pointerDown(track, { button: 0, pointerId: 1, clientX: 350 });
  fireEvent.pointerMove(track, { pointerId: 1, clientX: 500 });
  expect(document.querySelector('[data-timeline-ghost]')).not.toBeNull();
  fireEvent.pointerUp(track, { pointerId: 1, clientX: 500 });
  expect(addDubSegmentAt).toHaveBeenCalledWith(3.5, 5, 20);
  expect(document.querySelector('[data-timeline-ghost]')).toBeNull();
  expect(requestPlaybackSeek).not.toHaveBeenCalled();

  fireEvent.pointerDown(track, { button: 0, pointerId: 2, clientX: 450 });
  fireEvent.pointerUp(track, { pointerId: 2, clientX: 451 });
  expect(requestPlaybackSeek).toHaveBeenCalledWith('dub-preview', 4.5);
  expect(addDubSegmentAt).toHaveBeenCalledTimes(1);
});

it.each([
  ['B', {}],
  ['Ctrl+B', { ctrlKey: true }],
  ['Cmd+B', { metaKey: true }],
])('splits the line under the playhead with %s', (_name, modifiers) => {
  setup();
  fireEvent.keyDown(screen.getAllByRole('option')[0], { key: 'b', ...modifiers });
  expect(splitDubSegmentAtTime).toHaveBeenCalledWith('a', 1.5);
});

it('plays, pauses, rewinds and adds lines from the keyboard', () => {
  setup();
  const box = screen.getAllByRole('option')[0];
  fireEvent.keyDown(box, { key: ' ' });
  expect(requestPlaybackToggle).toHaveBeenCalledWith('dub-preview');
  fireEvent.keyDown(box, { key: 'k' });
  expect(requestPlaybackPause).toHaveBeenCalledWith('dub-preview');
  fireEvent.keyDown(box, { key: 'j' });
  expect(requestPlaybackSeek).toHaveBeenCalledWith('dub-preview', 0);
  fireEvent.keyDown(box, { key: 'l' });
  expect(requestPlaybackToggle).toHaveBeenCalledTimes(2);
  clock.paused = false;
  fireEvent.keyDown(box, { key: 'l' });
  expect(requestPlaybackToggle).toHaveBeenCalledTimes(2);
  fireEvent.keyDown(box, { key: 'n' });
  expect(addDubSegmentAt).toHaveBeenCalledWith(1.5, 3.5, 20);
});

it('ignores shortcuts while typing', () => {
  render(
    <div>
      <TimelineWorkspace
        segments={segments}
        disabled={false}
        selectedId={null}
        onSelect={vi.fn()}
      />
    </div>,
  );
  const section = screen.getByRole('region');
  const input = document.createElement('input');
  section.appendChild(input);
  fireEvent.keyDown(input, { key: 'n' });
  fireEvent.keyDown(input, { key: ' ' });
  expect(addDubSegmentAt).not.toHaveBeenCalled();
  expect(requestPlaybackToggle).not.toHaveBeenCalled();
});

it('keeps the voice speed on edge drags when the switch is on', () => {
  setup();
  fireEvent.click(screen.getByRole('button', { name: 'segmentEditing.resize_keep_speed' }));
  expect(timelineView.state.resizeMode).toBe('slot');
  const box = screen.getAllByRole('option')[0];
  const edge = box.querySelector<HTMLElement>('[data-edge="end"]')!;
  fireEvent.pointerDown(edge, { button: 0, pointerId: 3, clientX: 300 });
  fireEvent.pointerMove(box, { pointerId: 3, clientX: 350, altKey: true });
  fireEvent.pointerUp(box, { pointerId: 3, clientX: 350 });
  expect(moveResizeDubSegment).toHaveBeenCalledWith(
    'a',
    { start: 1, end: 3.5 },
    { keepSpeed: true },
  );
});

it('a locked line cannot be dragged, nudged or deleted, and unlocks from the toolbar', () => {
  setup({
    segments: [{ ...segments[0], locked: true }, segments[1]],
    selectedId: 'a',
  });
  const box = screen.getAllByRole('option')[0];
  expect(box.querySelector('[data-edge]')).toBeNull();
  fireEvent.pointerDown(box, { button: 0, pointerId: 4, clientX: 150 });
  fireEvent.pointerMove(box, { pointerId: 4, clientX: 250, altKey: true });
  fireEvent.pointerUp(box, { pointerId: 4, clientX: 250 });
  fireEvent.keyDown(box, { key: 'Delete' });
  fireEvent.keyDown(box, { key: 'Enter' });
  fireEvent.keyDown(box, { key: 'ArrowRight' });
  expect(moveResizeDubSegment).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'segmentEditing.split_playhead' })).toHaveProperty(
    'disabled',
    true,
  );
  fireEvent.click(screen.getByRole('button', { name: 'segmentEditing.unlock' }));
  expect(setDubSegmentsLocked).toHaveBeenCalledWith(new Set(['a']), false);
});
