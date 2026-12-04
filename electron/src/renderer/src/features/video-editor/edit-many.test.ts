/** Editing several clips at once, freeze frames and markers. */
import { describe, expect, it } from 'vitest';
import {
  emptyProject,
  findElement,
  MAIN_TRACK_ID,
  markersOf,
  parseProject,
  secondsOf,
  serializeProject,
  type EditorMedia,
  type EditorProject,
  type ElementRef,
} from './project';
import {
  adjacentMarker,
  copyElements,
  deleteElements,
  deleteSide,
  freezeFrame,
  insertMedia,
  moveElement,
  pasteElements,
  rippleDeleteElements,
  setKeyframe,
  setParam,
  sourceSecondsAt,
  toggleMarker,
  addMarker,
  removeMarker,
  splitElement,
} from './timeline-ops';

const video = (id: string, duration: number): EditorMedia => ({
  id,
  kind: 'video',
  name: id,
  url: `/audio/promo_media/${id}`,
  duration,
  width: 1080,
  height: 1920,
  has_audio: true,
});
const frame: EditorMedia = { ...video('frame.png', 0), kind: 'image', duration: null };

const layout = (project: EditorProject, trackId: string) =>
  project.tracks.overlay
    .concat(project.tracks.main as never)
    .find((track) => track.id === trackId)!
    .elements.map((element) => [('mediaId' in element ? element.mediaId : element.type), secondsOf(element.startTime), secondsOf(element.duration)]);
const mainLayout = (project: EditorProject) => layout(project, MAIN_TRACK_ID);

/** a (4 s), b (6 s), c (2 s) on the main track and two overlay clips on one track at 1–3 s and 5–7 s. */
function setup() {
  let project = emptyProject();
  const main: ElementRef[] = [];
  for (const media of [video('a.mp4', 4), video('b.mp4', 6), video('c.mp4', 2)]) {
    const added = insertMedia(project, media, 99);
    project = added.project;
    main.push(added.ref);
  }
  const first = insertMedia(project, video('o1.mp4', 2), 1, 'overlay');
  const second = insertMedia(first.project, video('o2.mp4', 2), 5, 'overlay');
  // Both overlays on one track.
  const moved = moveElement(second.project, second.ref, 5, first.ref.trackId);
  return { project: moved.project, main, overlay: [first.ref, moved.ref] };
}

describe('several clips at once', () => {
  it('deletes a selection in one edit', () => {
    const { project, main, overlay } = setup();
    const next = deleteElements(project, [main[0], overlay[0]]);
    expect(mainLayout(next)).toEqual([
      ['b.mp4', 0, 6],
      ['c.mp4', 6, 2],
    ]);
    // A plain delete leaves the overlay's gap.
    expect(layout(next, overlay[1].trackId)).toEqual([['o2.mp4', 5, 2]]);
  });

  it('ripple delete closes the gap on free tracks too', () => {
    const { project, overlay } = setup();
    const next = rippleDeleteElements(project, [overlay[0]]);
    expect(layout(next, overlay[1].trackId)).toEqual([['o2.mp4', 3, 2]]);
    // Deleting every clip of a track removes the track.
    expect(rippleDeleteElements(project, overlay).tracks.overlay).toHaveLength(0);
  });

  it('deletes the part left or right of the playhead', () => {
    const { project, main, overlay } = setup();
    // Playhead at 6 s is inside b (4–10 s) and o2 (5–7 s).
    const right = deleteSide(project, [main[1], overlay[1]], 6, 'right');
    expect(mainLayout(right.project)).toEqual([
      ['a.mp4', 0, 4],
      ['b.mp4', 4, 2],
      ['c.mp4', 6, 2],
    ]);
    expect(layout(right.project, overlay[1].trackId)[1]).toEqual(['o2.mp4', 5, 1]);
    expect(right.playhead).toBe(6);

    const left = deleteSide(project, [main[1]], 6, 'left');
    expect(mainLayout(left.project)).toEqual([
      ['a.mp4', 0, 4],
      ['b.mp4', 4, 4],
      ['c.mp4', 8, 2],
    ]);
    expect(secondsOf(findElement(left.project, main[1])!.element.trimStart)).toBe(2);
    // The frame that was under the playhead is now where b starts.
    expect(left.playhead).toBe(4);
    // A clip the playhead does not cross is left alone.
    expect(deleteSide(project, [main[0]], 6, 'left').project).toBe(project);
  });

  it('copies and pastes clips at the playhead, keeping their spacing', () => {
    const { project, main, overlay } = setup();
    const board = copyElements(project, [main[2], ...overlay])!;
    expect(board.media.map((media) => media.id).sort()).toEqual(['c.mp4', 'o1.mp4', 'o2.mp4']);
    const pasted = pasteElements(project, board, 4);
    // c goes into the main track at 4 s, between a and b.
    expect(mainLayout(pasted.project).map(([id, start]) => [id, start])).toEqual([
      ['a.mp4', 0],
      ['c.mp4', 4],
      ['b.mp4', 6],
      ['c.mp4', 12],
    ]);
    // The overlay pair keeps its 4 s spacing on one new track (the old one is busy there).
    const landed = pasted.refs.filter((ref) => ref.trackId !== MAIN_TRACK_ID);
    expect(new Set(landed.map((ref) => ref.trackId)).size).toBe(1);
    expect(layout(pasted.project, landed[0].trackId)).toEqual([
      ['o1.mp4', 4, 2],
      ['o2.mp4', 8, 2],
    ]);
    expect(new Set(pasted.refs.map((ref) => ref.elementId)).size).toBe(3);
    expect(pasted.refs.every((ref) => !board.items.some((item) => item.element.id === ref.elementId))).toBe(true);
  });

  it('pastes into a project that lacks the copied files', () => {
    const { project, main } = setup();
    const board = copyElements(project, [main[1]])!;
    const pasted = pasteElements(emptyProject(), board, 0);
    expect(pasted.project.media.map((media) => media.id)).toEqual(['b.mp4']);
    expect(mainLayout(pasted.project)).toEqual([['b.mp4', 0, 6]]);
  });
});

describe('freeze frame', () => {
  it('cuts the clip and holds the frame between the parts', () => {
    const { project, main } = setup();
    const frozen = freezeFrame(project, main[1], 6, frame, 3);
    expect(mainLayout(frozen.project)).toEqual([
      ['a.mp4', 0, 4],
      ['b.mp4', 4, 2],
      ['frame.png', 6, 3],
      ['b.mp4', 9, 4],
      ['c.mp4', 13, 2],
    ]);
    expect(frozen.ref.trackId).toBe(MAIN_TRACK_ID);
    expect(findElement(frozen.project, frozen.ref)!.element.type).toBe('image');
    expect(frozen.project.media.some((media) => media.id === 'frame.png' && media.kind === 'image')).toBe(true);
  });

  it('keeps the look of the moment it froze, keyframes included', () => {
    const { project, main } = setup();
    let styled = setParam(project, main[1], 'opacity', 0.5);
    styled = setKeyframe(styled, main[1], 'transform.positionX', 4, 0);
    styled = setKeyframe(styled, main[1], 'transform.positionX', 8, 400);
    const frozen = freezeFrame(styled, main[1], 6, frame);
    const params = findElement(frozen.project, frozen.ref)!.element.params;
    expect(params.opacity).toBe(0.5);
    expect(params['transform.positionX']).toBeCloseTo(200);
    expect(params.volume).toBeUndefined();
  });

  it('puts the still before or after the clip at its edges, and ripples a free track', () => {
    const { project, main, overlay } = setup();
    expect(mainLayout(freezeFrame(project, main[1], 4, frame, 1).project).slice(1, 3)).toEqual([
      ['frame.png', 4, 1],
      ['b.mp4', 5, 6],
    ]);
    const onOverlay = freezeFrame(project, overlay[0], 2, frame, 1);
    expect(layout(onOverlay.project, overlay[0].trackId)).toEqual([
      ['o1.mp4', 1, 1],
      ['frame.png', 2, 1],
      ['o1.mp4', 3, 1],
      ['o2.mp4', 6, 2],
    ]);
    // Outside the clip nothing happens.
    expect(freezeFrame(project, main[1], 1, frame).project).toBe(project);
  });

  it('reads the source time under the playhead', () => {
    const { project, main } = setup();
    const split = splitElement(project, main[1], 6);
    expect(sourceSecondsAt(findElement(split.project, split.ref)!.element, 7)).toBe(3);
  });
});

describe('markers', () => {
  it('adds, toggles off, steps between and survives saving', () => {
    let project = addMarker(emptyProject(), 5).project;
    project = toggleMarker(project, 2);
    expect(markersOf(project).map((marker) => marker.time)).toEqual([2, 5]);
    expect(adjacentMarker(project, 2, 1)).toBe(5);
    expect(adjacentMarker(project, 2, -1)).toBeNull();
    expect(adjacentMarker(project, 9, -1)).toBe(5);
    const restored = parseProject(serializeProject(project))!;
    expect(markersOf(restored)).toEqual(markersOf(project));
    project = toggleMarker(project, 2.01, 0.05);
    expect(markersOf(project).map((marker) => marker.time)).toEqual([5]);
    project = removeMarker(project, markersOf(project)[0].id);
    expect(markersOf(project)).toEqual([]);
  });

  it('reads projects from before markers, and drops broken ones', () => {
    const old = serializeProject(emptyProject());
    expect(markersOf(parseProject(old)!)).toEqual([]);
    const broken = JSON.stringify({ ...emptyProject(), markers: [{ id: 'x', time: -1 }, { id: 'y', time: 'soon' }, { id: 'z', time: 3 }] });
    expect(markersOf(parseProject(broken)!).map((marker) => marker.id)).toEqual(['z']);
  });
});
