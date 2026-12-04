import { describe, expect, it } from 'vitest';
import { emptyProject, MAIN_TRACK_ID, type EditorMedia, type ElementRef } from './project';
import { addText, deleteElement, insertMedia } from './timeline-ops';
import { allRefs, boxBetween, boxesMeet, existingRefs, rangeRefs, toggleRef } from './selection';

const video = (id: string, duration: number): EditorMedia => ({
  id,
  kind: 'video',
  name: id,
  url: `/audio/promo_media/${id}`,
  duration,
  width: 1080,
  height: 1920,
});

function project() {
  let current = emptyProject();
  const main: ElementRef[] = [];
  for (const id of ['a', 'b', 'c']) {
    const added = insertMedia(current, video(id, 2), 99);
    current = added.project;
    main.push(added.ref);
  }
  // A title over b (2–4 s) and one at the end (5–8 s).
  const early = addText(current, 2, 'early');
  const late = addText(early.project, 5, 'late');
  return { project: late.project, main, text: [early.ref, late.ref] };
}

describe('timeline selection', () => {
  it('toggles one clip in and out', () => {
    const { main } = project();
    expect(toggleRef([main[0]], main[1])).toEqual([main[0], main[1]]);
    expect(toggleRef([main[0], main[1]], main[0])).toEqual([main[1]]);
  });

  it('picks the clips between two clicks, across the tracks between them', () => {
    const { project: current, main, text } = project();
    // From the early title (text track, 2–5 s) down to c on the main track (4–6 s).
    const range = rangeRefs(current, text[0], main[2]);
    expect(range.map((ref) => ref.elementId).sort()).toEqual([text[0].elementId, main[1].elementId, main[2].elementId].sort());
    // On one track it is the run of clips between them.
    expect(rangeRefs(current, main[0], main[2])).toHaveLength(3);
    expect(rangeRefs(current, main[2], main[0]).every((ref) => ref.trackId === MAIN_TRACK_ID)).toBe(true);
  });

  it('forgets clips that are gone', () => {
    const { project: current, main } = project();
    expect(existingRefs(deleteElement(current, main[1]), main)).toEqual([main[0], main[2]]);
    expect(allRefs(current)).toHaveLength(5);
  });

  it('meets boxes drawn either way', () => {
    const box = boxBetween(100, 80, 20, 10);
    expect(box).toEqual({ left: 20, top: 10, right: 100, bottom: 80 });
    expect(boxesMeet(box, { left: 90, top: 70, right: 120, bottom: 90 })).toBe(true);
    expect(boxesMeet(box, { left: 100, top: 0, right: 120, bottom: 90 })).toBe(false);
  });
});
