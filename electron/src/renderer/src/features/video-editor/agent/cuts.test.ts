import { describe, expect, it } from 'vitest';
import { alignToBeats, keepRanges, mergeRanges, speechKeepRanges, type TimedWord } from './cuts';
import { MAIN_TRACK_ID, emptyProject, projectSeconds, secondsOf, type EditorMedia } from '../project';
import { insertMedia, setTransition } from '../timeline-ops';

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

const words = (...items: [string, number, number][]): TimedWord[] =>
  items.map(([word, start, end]) => ({ word, start, end }));

describe('speechKeepRanges', () => {
  it('drops fillers and shortens long pauses', () => {
    const ranges = speechKeepRanges(
      words(['Hello', 0.5, 0.9], ['um,', 1.0, 1.3], ['world', 1.4, 1.8], ['next', 4.0, 4.4], ['part', 4.5, 4.9]),
    );
    // The filler leaves a 0.5 s gap (kept), the 2.2 s pause is cut down.
    expect(ranges).toHaveLength(2);
    expect(ranges[0][0]).toBeCloseTo(0.4);
    expect(ranges[0][1]).toBeCloseTo(1.9);
    expect(ranges[1][0]).toBeCloseTo(3.9);
    expect(ranges[1][1]).toBeCloseTo(5.0);
  });

  it('understands two-word fillers and Vietnamese ones', () => {
    const ranges = speechKeepRanges(words(['ờ', 0, 0.3], ['you', 0.4, 0.5], ['know', 0.5, 0.7], ['Xin', 0.8, 1.0], ['chào', 1.0, 1.2]));
    expect(ranges).toEqual([[expect.closeTo(0.7, 5), expect.closeTo(1.3, 5)]]);
  });

  it('keeps nothing when only fillers were said', () => {
    expect(speechKeepRanges(words(['uh', 0, 1]))).toEqual([]);
  });
});

describe('mergeRanges', () => {
  it('joins overlapping ranges', () => {
    expect(mergeRanges([[3, 4], [0, 1], [0.5, 2]])).toEqual([[0, 2], [3, 4]]);
  });
});

describe('keepRanges', () => {
  it('keeps only the wanted stretches and closes the gaps on the main track', () => {
    const placed = insertMedia(emptyProject(), video('a.mp4', 10), 0);
    const result = keepRanges(placed.project, placed.ref, [[1, 3], [6, 8]]);
    expect(result.kept).toHaveLength(2);
    const main = result.project.tracks.main.elements;
    expect(main).toHaveLength(2);
    expect(secondsOf(main[0].trimStart)).toBeCloseTo(1);
    expect(secondsOf(main[1].trimStart)).toBeCloseTo(6);
    expect(projectSeconds(result.project)).toBeCloseTo(4);
  });

  it('deletes the clip when nothing is kept', () => {
    const placed = insertMedia(emptyProject(), video('a.mp4', 5), 0);
    expect(keepRanges(placed.project, placed.ref, [[20, 30]]).project.tracks.main.elements).toHaveLength(0);
  });
});

describe('alignToBeats', () => {
  it('puts every cut on a beat', () => {
    let project = emptyProject();
    for (const [id, length] of [['a', 2.3], ['b', 1.7], ['c', 3.1]] as const)
      project = insertMedia(project, video(id, 10), projectSeconds(project)).project;
    project = {
      ...project,
      tracks: {
        ...project.tracks,
        main: {
          ...project.tracks.main,
          elements: project.tracks.main.elements.map((element, index) => ({
            ...element,
            duration: Math.round([2.3, 1.7, 3.1][index] * 120000) as typeof element.duration,
          })),
        },
      },
    };
    const aligned = alignToBeats(project, 0.5, 0.25);
    const starts = aligned.tracks.main.elements.slice(1).map((element) => secondsOf(element.startTime));
    for (const start of starts) expect(((start - 0.25) / 0.5) % 1).toBeCloseTo(0, 5);
  });

  it('lands the cut, not the clip end, on the beat under a transition', () => {
    let project = emptyProject();
    project = insertMedia(project, video('a', 10), 0).project;
    project = insertMedia(project, video('b', 10), 20).project;
    const first = project.tracks.main.elements[0];
    project = setTransition(project, { trackId: MAIN_TRACK_ID, elementId: first.id }, 'fade', 0.5);
    const aligned = alignToBeats(project, 0.75);
    const cut = secondsOf(aligned.tracks.main.elements[1].startTime);
    expect((cut / 0.75) % 1).toBeCloseTo(0, 5);
  });
});
