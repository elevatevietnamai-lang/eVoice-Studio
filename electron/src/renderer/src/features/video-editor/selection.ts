/**
 * Which clips are selected on the timeline. A click picks one clip,
 * Ctrl/⌘+click adds or removes one, Shift+click picks every clip between the
 * last clicked clip and this one, and dragging a box over empty track space
 * picks the clips it touches.
 */
import { allTracks, findElement, type EditorProject, type ElementRef } from './project';

export const sameRef = (a: ElementRef, b: ElementRef) => a.elementId === b.elementId && a.trackId === b.trackId;

export const hasRef = (refs: readonly ElementRef[], ref: ElementRef) => refs.some((item) => sameRef(item, ref));

/** Adds the clip, or takes it out when it is already selected. */
export function toggleRef(refs: readonly ElementRef[], ref: ElementRef): ElementRef[] {
  return hasRef(refs, ref) ? refs.filter((item) => !sameRef(item, ref)) : [...refs, ref];
}

/** The refs that still name a clip (after an undo, a delete or an agent edit). */
export function existingRefs(project: EditorProject, refs: readonly ElementRef[]): ElementRef[] {
  return refs.filter((ref) => findElement(project, ref));
}

/**
 * Every clip from `anchor` to `target`: on the tracks from one to the other
 * (top to bottom), lying within the time from the earlier start to the later end.
 */
export function rangeRefs(project: EditorProject, anchor: ElementRef, target: ElementRef): ElementRef[] {
  const a = findElement(project, anchor);
  const b = findElement(project, target);
  if (!a || !b) return [target];
  const tracks = allTracks(project);
  const rows = [tracks.indexOf(a.track), tracks.indexOf(b.track)].sort((x, y) => x - y);
  const start = Math.min(a.element.startTime, b.element.startTime);
  const end = Math.max(a.element.startTime + a.element.duration, b.element.startTime + b.element.duration);
  return tracks
    .slice(rows[0], rows[1] + 1)
    .flatMap((track) =>
      track.elements
        .filter((element) => element.startTime >= start && element.startTime + element.duration <= end)
        .map((element) => ({ trackId: track.id, elementId: element.id })),
    );
}

export function allRefs(project: EditorProject): ElementRef[] {
  return allTracks(project).flatMap((track) => track.elements.map((element) => ({ trackId: track.id, elementId: element.id })));
}

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export const boxesMeet = (a: Box, b: Box) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/** The box between two pointer positions, whichever way the drag went. */
export const boxBetween = (x0: number, y0: number, x1: number, y1: number): Box => ({
  left: Math.min(x0, x1),
  top: Math.min(y0, y1),
  right: Math.max(x0, x1),
  bottom: Math.max(y0, y1),
});
