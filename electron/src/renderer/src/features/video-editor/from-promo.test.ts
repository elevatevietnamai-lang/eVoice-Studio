import { describe, expect, it } from 'vitest';
import { emptyDraft, programLength, shotFor, type PromoDraft, type PromoMedia } from '@/features/promo/promo-model';
import { snapToBeats } from '@/features/promo/timeline-model';
import { PROMO_TRANSITION, projectFromPromo } from './from-promo';
import { projectSeconds, secondsOf } from './project';
import { NO_GRID } from '@/features/promo/beat-grid';
import type { TimelineElement } from '@/lib/opencut/vendor/timeline/types';

const media = (id: string, kind: PromoMedia['kind'], duration: number | null, width = 1920, height = 1080): PromoMedia => ({
  id,
  kind,
  name: `${id}`,
  duration,
  width,
  height,
  url: `/audio/promo_media/${id}`,
});

function draft(patch: Partial<PromoDraft> = {}): PromoDraft {
  const shots = [
    { ...shotFor(media('a.mp4', 'video', 10), 'a'), duration: 3, start: 2, transition: 'fade' as const },
    { ...shotFor(media('b.png', 'image', null), 'b'), duration: 2.5, transition: 'slide' as const, transitionSeconds: 0.6 },
    { ...shotFor(media('c.mp4', 'video', 8), 'c'), duration: 4, transition: 'cut' as const },
  ];
  return { ...emptyDraft(), shots, logo: null, ...patch };
}

const frame = 1 / 30;

describe('projectFromPromo', () => {
  it('lasts as long as the Promo render', () => {
    for (const d of [draft(), draft({ logo: media('logo.png', 'image', null, 400, 400), outroSeconds: 2 })]) {
      const project = projectFromPromo(d, NO_GRID);
      expect(Math.abs(projectSeconds(project) - programLength(d))).toBeLessThan(frame);
    }
  });

  it('keeps each shot’s source start and length, and the transition into the next', () => {
    const project = projectFromPromo(draft(), NO_GRID);
    const [a, b, c] = project.tracks.main.elements;
    expect(secondsOf(a.trimStart)).toBeCloseTo(2);
    expect(secondsOf(a.duration)).toBeCloseTo(3);
    // Shot b's slide plays out of shot a; shot c is a cut, so b has none.
    expect(a.params['transition.type']).toBe('slide');
    expect(a.params['transition.duration']).toBeCloseTo(0.6);
    expect(b.params['transition.type']).toBeUndefined();
    expect(c.type).toBe('video');
  });

  it('maps every Promo transition to one the editor draws', () => {
    expect(PROMO_TRANSITION.cut).toBe('none');
    expect(PROMO_TRANSITION.dip).toBe('black');
    expect(PROMO_TRANSITION.circle).toBe('fade');
  });

  it('zooms with scale keyframes and covers the frame', () => {
    const project = projectFromPromo(draft(), NO_GRID);
    const still = project.tracks.main.elements[1];
    expect(still.animations).toBeTruthy();
    const video = project.tracks.main.elements[0];
    // A 16:9 clip covering a 9:16 frame grows by (16/9)².
    expect(video.params['transform.scaleX']).toBeCloseTo((16 / 9) ** 2, 3);
  });

  it('puts music, narration, titles, the logo ending and the watermark on their tracks', () => {
    const logo = media('logo.png', 'image', null, 400, 200);
    const d = draft({
      logo,
      outroSeconds: 2,
      watermark: 'top_right',
      look: 'warm',
      music: media('m.mp3', 'audio', 60),
      musicVolume: 0.5,
      narration: media('n.wav', 'audio', 5),
      overlays: [{ key: 'o', media: media('t.webm', 'video', 2), shotKey: 'b', start: 0.5, label: 'Sale' }],
    });
    const project = projectFromPromo(d, NO_GRID);
    const main = project.tracks.main.elements;
    expect(main).toHaveLength(4);
    expect(main[3].type).toBe('image');
    expect(project.background).toBe(d.outroColor);
    expect(main[0].params['filter.preset']).toBe('warm');
    const [music, narration] = project.tracks.audio;
    expect(music.name).toBe('Music');
    expect(secondsOf(music.elements[0].duration)).toBeCloseTo(programLength(d), 2);
    expect(music.elements[0].params.volume).toBeCloseTo(-6, 0);
    expect(narration.name).toBe('Narration');
    const title = project.tracks.overlay.flatMap((track): TimelineElement[] => track.elements).find((item) => item.name === 'Sale')!;
    // Anchored to shot b: half a second after b starts (3 − 0.6 overlap).
    expect(secondsOf(title.startTime)).toBeCloseTo(2.9, 2);
    const mark = project.tracks.overlay.flatMap((track): TimelineElement[] => track.elements).find((item) => item.params.opacity === 0.8)!;
    expect(mark.params['transform.positionX'] as number).toBeGreaterThan(0);
    expect(mark.params['transform.positionY'] as number).toBeLessThan(0);
    expect(secondsOf(mark.duration)).toBeCloseTo(programLength(d) - 2, 2);
  });

  it('cuts on the beat like the render, the music starting on a beat', () => {
    const d = draft({ music: media('m.mp3', 'audio', 60), snapToBeats: true });
    const grid = { period: 0.5, phase: 0.2 };
    const project = projectFromPromo(d, grid);
    const snapped = snapToBeats(d, grid.period);
    expect(Math.abs(projectSeconds(project) - programLength(snapped))).toBeLessThan(frame);
    expect(secondsOf(project.tracks.audio[0].elements[0].trimStart)).toBeCloseTo(0.2);
  });
});
