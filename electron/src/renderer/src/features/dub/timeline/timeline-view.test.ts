import { afterEach, describe, expect, it } from 'vitest';
import {
  MAX_PX_PER_SEC,
  clampPxPerSec,
  resetTimelineView,
  rulerStep,
  rulerTicks,
  setTimelineZoom,
  timelineView,
  toggleTimelineTrack,
  zoomAround,
} from './timeline-view';

afterEach(resetTimelineView);

describe('zoomAround', () => {
  it('keeps the time under the pointer fixed', () => {
    const next = zoomAround({ pxPerSec: 20, scrollLeft: 400, anchorX: 300, factor: 2, fit: 1 });
    expect(next.pxPerSec).toBe(40);
    // (400 + 300) / 20 = 35 s before; (scrollLeft + 300) / 40 after.
    expect((next.scrollLeft + 300) / 40).toBeCloseTo(35);
  });

  it('returns to fit mode instead of zooming out past it', () => {
    expect(zoomAround({ pxPerSec: 3, scrollLeft: 50, anchorX: 0, factor: 0.25, fit: 2 })).toEqual({
      pxPerSec: null,
      scrollLeft: 0,
    });
  });

  it('caps zoom-in', () => {
    const next = zoomAround({ pxPerSec: 300, scrollLeft: 0, anchorX: 0, factor: 4, fit: 1 });
    expect(next.pxPerSec).toBe(MAX_PX_PER_SEC);
  });
});

it('clamps to fit even when fit is above the zoom cap (very short clips)', () => {
  expect(clampPxPerSec(10, 900)).toBe(900);
  expect(clampPxPerSec(1000, 50)).toBe(MAX_PX_PER_SEC);
});

describe('ruler', () => {
  it('spaces labels at least ~72 px apart at any zoom', () => {
    for (const pxPerSec of [0.25, 1, 7, 40, 160, 400]) {
      const { major, minor } = rulerStep(pxPerSec);
      expect(major * pxPerSec).toBeGreaterThanOrEqual(72);
      expect(major / minor).toBeGreaterThan(1);
    }
  });

  it('lists ticks for the visible window only, majors on the step', () => {
    const ticks = rulerTicks(100, 10, 12);
    expect(ticks[0].time).toBe(10);
    expect(ticks.at(-1)!.time).toBeLessThanOrEqual(12);
    expect(ticks.filter((tick) => tick.major).map((tick) => tick.time)).toEqual([10, 11, 12]);
    expect(ticks.length).toBeLessThan(30);
  });
});

it('keeps view state out of the session: zoom and hidden tracks only', () => {
  setTimelineZoom(55);
  toggleTimelineTrack('source');
  expect(timelineView.state).toEqual({
    pxPerSec: 55,
    hiddenTracks: ['source'],
    resizeMode: 'speed',
  });
  toggleTimelineTrack('source');
  expect(timelineView.state.hiddenTracks).toEqual([]);
});
