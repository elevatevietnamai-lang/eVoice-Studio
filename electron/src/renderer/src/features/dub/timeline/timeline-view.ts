import { Store } from '@tanstack/store';
import { useStore } from '@tanstack/react-store';

/**
 * View state of the dub timeline workspace: zoom and which tracks show.
 * Kept apart from `dubSession` so zooming or hiding a track never lands in
 * undo history, the draft, or a saved project.
 */
export type TimelineTrackId = 'video' | 'subtitles' | 'dub' | 'source' | 'bgm';

export type TimelineView = {
  /** Pixels per second; `null` fits the whole job into the viewport. */
  pxPerSec: number | null;
  hiddenTracks: TimelineTrackId[];
  /**
   * What dragging a box edge changes: `speed` (default, as before) re-times
   * the voice to fill the new slot; `slot` keeps the voice's pace.
   */
  resizeMode: 'speed' | 'slot';
};

export const MAX_PX_PER_SEC = 400;
/** Width used before the viewport has been measured (and in jsdom). */
export const FALLBACK_VIEWPORT_PX = 1000;

const initialView = (): TimelineView => ({
  pxPerSec: null,
  hiddenTracks: [],
  resizeMode: 'speed',
});

export const timelineView = new Store<TimelineView>(initialView());
export const useTimelineView = () => useStore(timelineView);

export function setTimelineZoom(pxPerSec: number | null) {
  timelineView.setState((view) => ({ ...view, pxPerSec }));
}

export function toggleTimelineTrack(track: TimelineTrackId) {
  timelineView.setState((view) => ({
    ...view,
    hiddenTracks: view.hiddenTracks.includes(track)
      ? view.hiddenTracks.filter((id) => id !== track)
      : [...view.hiddenTracks, track],
  }));
}

export function setTimelineResizeMode(resizeMode: TimelineView['resizeMode']) {
  timelineView.setState((view) => ({ ...view, resizeMode }));
}

export function resetTimelineView() {
  timelineView.setState(initialView);
}

/**
 * How far a group drag may move the unlocked lines in `ids`: never before 0
 * or past `duration`, and — unless `allowOverlap` — never into a line that
 * is not moving. Lines that already overlap a neighbour are not pushed
 * apart, so the range always contains 0.
 */
export function groupMoveBounds(
  segments: ReadonlyArray<{ id: string; start: number; end: number; locked?: boolean }>,
  ids: ReadonlySet<string>,
  duration: number,
  allowOverlap = false,
) {
  const moving = (index: number) => {
    const segment = segments[index];
    return Boolean(segment && ids.has(segment.id) && !segment.locked);
  };
  let min = -Infinity;
  let max = Infinity;
  for (let index = 0; index < segments.length; index += 1) {
    if (!moving(index)) continue;
    const segment = segments[index];
    min = Math.max(min, -segment.start);
    if (Number.isFinite(duration)) max = Math.min(max, duration - segment.end);
    if (allowOverlap) continue;
    const prev = segments[index - 1];
    const next = segments[index + 1];
    if (prev && !moving(index - 1)) min = Math.max(min, Math.min(0, prev.end - segment.start));
    if (next && !moving(index + 1)) max = Math.min(max, Math.max(0, next.start - segment.end));
  }
  if (min === -Infinity) return { min: 0, max: 0 };
  return { min: Math.min(0, min), max: Math.max(0, max) };
}

/** Zoom never goes below "whole job fits" nor above MAX_PX_PER_SEC. */
export function clampPxPerSec(pxPerSec: number, fit: number) {
  return Math.min(Math.max(fit, MAX_PX_PER_SEC), Math.max(fit, pxPerSec));
}

/**
 * Zoom by `factor` keeping the time under `anchorX` (px from the viewport's
 * left edge) in place. Returns `pxPerSec: null` once zoomed back to fit.
 */
export function zoomAround({
  pxPerSec,
  scrollLeft,
  anchorX,
  factor,
  fit,
}: {
  pxPerSec: number;
  scrollLeft: number;
  anchorX: number;
  factor: number;
  fit: number;
}): { pxPerSec: number | null; scrollLeft: number } {
  const next = clampPxPerSec(pxPerSec * factor, fit);
  if (next <= fit * 1.0001) return { pxPerSec: null, scrollLeft: 0 };
  const anchorTime = (scrollLeft + anchorX) / pxPerSec;
  return { pxPerSec: next, scrollLeft: Math.max(0, anchorTime * next - anchorX) };
}

/** Labelled step → unlabelled sub-step, both in seconds. */
const RULER_STEPS: Array<[number, number]> = [
  [0.1, 0.02],
  [0.2, 0.05],
  [0.5, 0.1],
  [1, 0.2],
  [2, 0.5],
  [5, 1],
  [10, 2],
  [15, 5],
  [30, 10],
  [60, 10],
  [120, 30],
  [300, 60],
  [600, 120],
  [900, 300],
  [1800, 300],
  [3600, 600],
];

/** Smallest labelled tick step that leaves at least `minLabelPx` between labels. */
export function rulerStep(pxPerSec: number, minLabelPx = 72) {
  const [major, minor] =
    RULER_STEPS.find(([step]) => step * pxPerSec >= minLabelPx) ?? RULER_STEPS.at(-1)!;
  return { major, minor };
}

/** Ticks inside [start, end], each flagged major (labelled) or minor. */
export function rulerTicks(pxPerSec: number, start: number, end: number) {
  const { major, minor } = rulerStep(pxPerSec);
  const ticks: Array<{ time: number; major: boolean }> = [];
  const first = Math.max(0, Math.floor(start / minor));
  for (let index = first; index * minor <= end; index += 1) {
    const time = Math.round(index * minor * 1000) / 1000;
    const ratio = time / major;
    ticks.push({ time, major: Math.abs(ratio - Math.round(ratio)) < 1e-6 });
  }
  return ticks;
}
