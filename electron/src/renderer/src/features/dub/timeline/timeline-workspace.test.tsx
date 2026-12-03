import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { requestPlaybackSeek } from '@/lib/audio/playback-clock';
import { moveResizeDubSegment } from '../dub-session';
import type { DubSegment } from '../dub-session';
import { TimelineWorkspace } from './timeline-workspace';
import { resetTimelineView, timelineView } from './timeline-view';

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('../dub-session', () => ({
  deleteDubSegment: vi.fn(),
  moveResizeDubSegment: vi.fn(),
  shiftScaleDubSegments: vi.fn(),
}));
vi.mock('@/lib/audio/playback-clock', () => ({
  usePlaybackClock: () => ({ duration: 0, time: 0 }),
  requestPlaybackRange: vi.fn(),
  requestPlaybackSeek: vi.fn(),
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

const many = (count: number, length = 1.5, gap = 0.5): DubSegment[] =>
  Array.from({ length: count }, (_, index) => ({
    id: `s${index}`,
    start: index * (length + gap),
    end: index * (length + gap) + length,
    text: 'hello there',
    text_original: 'hello there',
  }));

const setup = (
  segments: DubSegment[],
  props: Partial<Parameters<typeof TimelineWorkspace>[0]> = {},
) =>
  render(
    <TimelineWorkspace
      segments={segments}
      disabled={false}
      mediaDuration={segments.at(-1)!.end + 1}
      selectedId={null}
      onSelect={vi.fn()}
      {...props}
    />,
  );

it('mounts only the visible window of a 2000-line job', () => {
  const segments = many(2000);
  setup(segments);
  // Fit mode squeezes everything into view; zoom in so a window applies.
  act(() => timelineView.setState((view) => ({ ...view, pxPerSec: 100 })));
  const options = screen.getAllByRole('option');
  expect(options.length).toBeGreaterThan(3);
  expect(options.length).toBeLessThan(40);
  expect(options[0].dataset.timelineSegment).toBe('s0');
});

it('keeps the next segment mounted and focused when arrowing past the window', () => {
  const segments = many(200);
  const onSelect = vi.fn();
  setup(segments, { onSelect });
  act(() => timelineView.setState((view) => ({ ...view, pxPerSec: 100 })));
  const viewport = document.querySelector<HTMLElement>('[data-timeline-viewport]')!;
  // Walk right far beyond the first viewport (1000 px = 10 s = 5 segments).
  for (let step = 0; step < 30; step += 1) {
    const focused = document.activeElement as HTMLElement;
    const target = focused?.dataset.timelineSegment
      ? focused
      : screen.getAllByRole('option').find((option) => option.tabIndex === 0)!;
    fireEvent.keyDown(target, { key: 'ArrowRight' });
  }
  expect(onSelect).toHaveBeenLastCalledWith('s30');
  const focused = document.activeElement as HTMLElement;
  expect(focused.dataset.timelineSegment).toBe('s30');
  expect(focused.tabIndex).toBe(0);
  expect(viewport.scrollLeft).toBeGreaterThan(0);
});

it('scrubs the playhead by dragging the ruler', () => {
  setup(many(10));
  act(() => timelineView.setState((view) => ({ ...view, pxPerSec: 50 })));
  const ruler = screen.getByRole('slider', { name: 'segmentEditing.ruler' });
  vi.spyOn(ruler, 'getBoundingClientRect').mockReturnValue({ left: 0 } as DOMRect);
  fireEvent.pointerDown(ruler, { button: 0, pointerId: 1, clientX: 100 });
  fireEvent.pointerMove(ruler, { pointerId: 1, clientX: 250 });
  fireEvent.pointerUp(ruler, { pointerId: 1, clientX: 250 });
  fireEvent.pointerMove(ruler, { pointerId: 1, clientX: 400 });
  expect(vi.mocked(requestPlaybackSeek).mock.calls).toEqual([
    ['dub-preview', 2],
    ['dub-preview', 5],
  ]);
});

it.each([['ctrlKey'], ['metaKey']])('zooms around the pointer with %s + wheel', (modifier) => {
  setup(many(100));
  act(() => timelineView.setState((view) => ({ ...view, pxPerSec: 20 })));
  const viewport = document.querySelector<HTMLElement>('[data-timeline-viewport]')!;
  vi.spyOn(viewport, 'getBoundingClientRect').mockReturnValue({ left: 0 } as DOMRect);
  // Time under the pointer before: (0 + 300) / 20 = 15 s.
  const wheel = new WheelEvent('wheel', {
    deltaY: -200,
    clientX: 300,
    cancelable: true,
    [modifier]: true,
  });
  act(() => {
    viewport.dispatchEvent(wheel);
  });
  expect(wheel.defaultPrevented).toBe(true);
  const pxPerSec = timelineView.state.pxPerSec!;
  expect(pxPerSec).toBeGreaterThan(20);
  expect((viewport.scrollLeft + 300) / pxPerSec).toBeCloseTo(15, 3);
});

it('leaves plain wheel scrolling alone', () => {
  setup(many(100));
  const viewport = document.querySelector<HTMLElement>('[data-timeline-viewport]')!;
  const wheel = new WheelEvent('wheel', { deltaY: -200, cancelable: true });
  viewport.dispatchEvent(wheel);
  expect(wheel.defaultPrevented).toBe(false);
  expect(timelineView.state.pxPerSec).toBeNull();
});

it('drags a segment in seconds at the current zoom', () => {
  setup(many(10));
  act(() => timelineView.setState((view) => ({ ...view, pxPerSec: 100 })));
  const box = screen.getAllByRole('option')[1];
  fireEvent.pointerDown(box, { button: 0, pointerId: 2, clientX: 300 });
  // 25 px at 100 px/s = 0.25 s, held with Alt so no snap kicks in.
  fireEvent.pointerMove(box, { pointerId: 2, clientX: 325, altKey: true });
  fireEvent.pointerUp(box, { pointerId: 2, clientX: 325 });
  expect(moveResizeDubSegment).toHaveBeenCalledWith(
    's1',
    { start: 2.25, end: 3.75 },
    { keepSpeed: false },
  );
});

it('hides and shows a track without touching the segments', () => {
  setup(many(3));
  fireEvent.click(screen.getAllByRole('button', { name: 'segmentEditing.track_hide' })[0]);
  expect(screen.queryByRole('listbox')).toBeNull();
  expect(timelineView.state.hiddenTracks).toEqual(['subtitles']);
  fireEvent.click(screen.getByRole('button', { name: 'segmentEditing.track_show' }));
  expect(screen.getByRole('listbox')).toBeTruthy();
});
