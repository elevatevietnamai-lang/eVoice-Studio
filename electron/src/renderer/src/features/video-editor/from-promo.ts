/**
 * Turns a Promo video draft into an editor project, so an ad laid out on the
 * Promo page keeps being edited on the full timeline.
 *
 * What carries over, timed the way `/promo/render` would play it:
 * - shots become main-track clips (source start, length, cover/contain,
 *   zoom motion as scale keyframes, the look as the clip's colour preset);
 * - each shot's transition becomes the transition out of the shot before it;
 * - with **Cut on the beat**, the snapped shot lengths and the music start
 *   on the beat (`snapToBeats`, `musicOffset`);
 * - music and narration each get an audio track (music volume, a fade out);
 * - animated titles and HTML scenes (already rendered, transparent) go on
 *   overlay tracks at their anchored time;
 * - the logo ending becomes a logo still on the main track over the ending
 *   colour, and the watermark a logo overlay in its corner for the whole video.
 *
 * The editor has fewer transitions than Promo: `flash`, `circle` and `blur`
 * open as a fade (`PROMO_TRANSITION`), and the video is never longer than in Promo.
 */
import type { TimelineElement, VideoTrack } from '@/lib/opencut/vendor/timeline/types';
import { mediaTime } from '@/lib/opencut/vendor/wasm';
import { clampTransition, programLength, timeline, type PromoDraft, type PromoMedia, type PromoTransition } from '@/features/promo/promo-model';
import { snapToBeats, overlayStart } from '@/features/promo/timeline-model';
import { beatSyncActive, musicOffset, type BeatGrid } from '@/features/promo/beat-grid';
import { MAIN_TRACK_ID, SHAPE_SIZE, emptyProject, ticks, type EditorMedia, type EditorProject } from './project';
import { addMedia, clipFor, insertMedia, setKeyframe, setParam } from './timeline-ops';
import type { TransitionType } from './transitions';

/** Promo transitions the editor draws differently (or not at all) map to the closest one. */
export const PROMO_TRANSITION: Record<PromoTransition, TransitionType> = {
  cut: 'none',
  fade: 'fade',
  flash: 'fade',
  dip: 'black',
  slide: 'slide',
  push: 'push',
  wipe: 'wipe',
  zoom: 'zoom',
  circle: 'fade',
  blur: 'fade',
};

/** How much a zoom_in / zoom_out shot grows over its length (promo_video.py's Ken Burns). */
const ZOOM_AMOUNT = 0.12;
const OUTRO_FADE_SECONDS = 0.6;
const MUSIC_FADE_OUT_SECONDS = 1.5;
/** The logo ending shows the logo at this share of the frame's short side. */
const OUTRO_LOGO_SHARE = 0.4;
/** The watermark logo is this share of the frame's width, this far from the edge. */
const WATERMARK_SHARE = 0.16;
const WATERMARK_MARGIN = 0.04;
const WATERMARK_OPACITY = 0.8;

const editorMedia = (media: PromoMedia, hasAudio?: boolean): EditorMedia => ({
  id: media.id,
  kind: media.kind,
  name: media.name,
  url: media.url,
  duration: media.duration,
  width: media.width,
  height: media.height,
  ...(hasAudio === undefined ? {} : { has_audio: hasAudio }),
});

/** Scale that makes a contain-fitted picture cover the frame instead. */
function coverScale(media: PromoMedia, frame: { width: number; height: number }): number {
  if (!media.width || !media.height) return 1;
  const wide = frame.width / media.width;
  const tall = frame.height / media.height;
  return Math.max(wide, tall) / Math.min(wide, tall);
}

/** Scale that draws a contain-fitted picture `share` of the frame's width (or short side). */
function logoScale(media: PromoMedia, frame: { width: number; height: number }, pixels: number): { scale: number; width: number; height: number } {
  const width = media.width || 1;
  const height = media.height || 1;
  const contain = Math.min(frame.width / width, frame.height / height);
  const scale = Math.min(1, pixels / Math.max(width * contain, height * contain));
  return { scale, width: width * contain * scale, height: height * contain * scale };
}

function mainElements(project: EditorProject): VideoTrack['elements'] {
  return project.tracks.main.elements;
}

function withMain(project: EditorProject, elements: VideoTrack['elements']): EditorProject {
  return { ...project, tracks: { ...project.tracks, main: { ...project.tracks.main, elements } } };
}

const ref = (elementId: string) => ({ trackId: MAIN_TRACK_ID, elementId });

/**
 * The editor project for `draft`. `grid` is the music's beat grid
 * (`/promo/beats`), needed only when the draft cuts on the beat.
 */
export function projectFromPromo(draft: PromoDraft, grid: BeatGrid, name = ''): EditorProject {
  const synced = beatSyncActive(draft, grid);
  const timed = synced ? snapToBeats(draft, grid.period) : draft;
  const frame = SHAPE_SIZE[timed.shape];
  let project: EditorProject = { ...emptyProject(), name, shape: timed.shape, fps: timed.fps };
  const outro = timed.logo && timed.shots.length ? Math.max(0, timed.outroSeconds) : 0;
  if (outro > 0) project = { ...project, background: timed.outroColor };

  // Shots, end to end; transition `k` overlaps shot k-1 with shot k.
  const elements: TimelineElement[] = [];
  let cursor = 0;
  timed.shots.forEach((shot, index) => {
    project = addMedia(project, editorMedia(shot.media));
    const clip = clipFor(editorMedia(shot.media), ticks(cursor)) as TimelineElement;
    const duration = ticks(shot.duration);
    const element = { ...clip, duration } as TimelineElement;
    if (element.type === 'video' && element.sourceDuration != null) {
      const start = Math.min(ticks(shot.start), Math.max(0, element.sourceDuration - duration));
      element.trimStart = mediaTime({ ticks: start });
      element.trimEnd = mediaTime({ ticks: Math.max(0, element.sourceDuration - start - duration) });
    }
    if (timed.look !== 'none') element.params = { ...element.params, 'filter.preset': timed.look };
    const next = timed.shots[index + 1];
    const into = next ?? (outro > 0 ? { transition: 'fade' as const, transitionSeconds: OUTRO_FADE_SECONDS, duration: outro } : null);
    if (into && into.transition !== 'cut') {
      const seconds = clampTransition(into.transitionSeconds, shot.duration, into.duration);
      if (seconds > 0)
        element.params = {
          ...element.params,
          'transition.type': PROMO_TRANSITION[into.transition],
          'transition.duration': seconds,
        };
      cursor += shot.duration - seconds;
    } else cursor += shot.duration;
    elements.push(element);
  });
  project = withMain(project, elements as VideoTrack['elements']);

  // Fit and motion, once the clips are on the track.
  timed.shots.forEach((shot, index) => {
    const id = mainElements(project)[index].id;
    const base = shot.fit === 'cover' ? coverScale(shot.media, frame) : 1;
    if (shot.motion === 'none') {
      if (base !== 1) {
        project = setParam(project, ref(id), 'transform.scaleX', base);
        project = setParam(project, ref(id), 'transform.scaleY', base);
      }
      return;
    }
    const start = mainElements(project)[index].startTime / ticks(1);
    const [from, to] = shot.motion === 'zoom_in' ? [base, base * (1 + ZOOM_AMOUNT)] : [base * (1 + ZOOM_AMOUNT), base];
    for (const axis of ['transform.scaleX', 'transform.scaleY'] as const) {
      project = setKeyframe(project, ref(id), axis, start, from);
      project = setKeyframe(project, ref(id), axis, start + shot.duration, to);
    }
  });

  // The logo ending: the logo still over the ending colour.
  if (outro > 0 && timed.logo) {
    const logo = editorMedia(timed.logo);
    const placed = insertMedia(project, logo, programLength(timed), 'main');
    project = placed.project;
    const element = mainElements(project).find((item) => item.id === placed.ref.elementId)!;
    const { scale } = logoScale(timed.logo, frame, Math.min(frame.width, frame.height) * OUTRO_LOGO_SHARE);
    project = withMain(
      project,
      mainElements(project).map((item) =>
        item.id === element.id
          ? ({ ...item, duration: ticks(outro), params: { ...item.params, 'transform.scaleX': scale, 'transform.scaleY': scale } } as typeof item)
          : item,
      ),
    );
  }
  const shotsEnd = timeline(timed).length - outro;

  // Animated titles and scenes: transparent renders on overlay tracks.
  for (const overlay of timed.overlays) {
    const placed = insertMedia(project, editorMedia(overlay.media, false), overlayStart(timed, overlay), 'overlay');
    project = {
      ...placed.project,
      tracks: {
        ...placed.project.tracks,
        overlay: placed.project.tracks.overlay.map((track) =>
          track.id === placed.ref.trackId
            ? ({ ...track, elements: track.elements.map((item) => (item.id === placed.ref.elementId ? { ...item, name: overlay.label || item.name } : item)) } as typeof track)
            : track,
        ),
      },
    };
  }

  // The watermark: the logo in its corner over every shot.
  if (timed.logo && timed.watermark !== 'none' && shotsEnd > 0) {
    const logo = editorMedia(timed.logo);
    const size = logoScale(timed.logo, frame, frame.width * WATERMARK_SHARE);
    const margin = Math.min(frame.width, frame.height) * WATERMARK_MARGIN;
    const [row, column] = timed.watermark.split('_') as ['top' | 'bottom', 'left' | 'center' | 'right'];
    const x = column === 'center' ? 0 : (column === 'left' ? -1 : 1) * (frame.width / 2 - margin - size.width / 2);
    const y = (row === 'top' ? -1 : 1) * (frame.height / 2 - margin - size.height / 2);
    const placed = insertMedia(project, logo, 0, 'overlay');
    project = placed.project;
    for (const [key, value] of [
      ['transform.scaleX', size.scale],
      ['transform.scaleY', size.scale],
      ['transform.positionX', Math.round(x)],
      ['transform.positionY', Math.round(y)],
      ['opacity', WATERMARK_OPACITY],
    ] as const)
      project = setParam(project, placed.ref, key, value);
    project = {
      ...project,
      tracks: {
        ...project.tracks,
        overlay: project.tracks.overlay.map((track) =>
          track.id === placed.ref.trackId
            ? ({ ...track, elements: track.elements.map((item) => (item.id === placed.ref.elementId ? { ...item, duration: ticks(shotsEnd) } : item)) } as typeof track)
            : track,
        ),
      },
    };
  }

  // Sound: the music from its (beat) start for the whole video, the narration from 0.
  const length = programLength(timed);
  if (timed.music) {
    const placed = insertMedia(project, editorMedia(timed.music), 0);
    project = placed.project;
    const offset = synced ? musicOffset(draft, grid) : 0;
    const volume = timed.musicVolume > 0 ? 20 * Math.log10(timed.musicVolume) : -60;
    project = {
      ...project,
      tracks: {
        ...project.tracks,
        audio: project.tracks.audio.map((track) =>
          track.id !== placed.ref.trackId
            ? track
            : {
                ...track,
                name: 'Music',
                elements: track.elements.map((item) => {
                  if (item.id !== placed.ref.elementId || item.sourceDuration == null) return item;
                  const start = Math.min(ticks(offset), item.sourceDuration);
                  const duration = Math.max(ticks(0.1), Math.min(ticks(length), item.sourceDuration - start));
                  return {
                    ...item,
                    trimStart: mediaTime({ ticks: start }),
                    duration: mediaTime({ ticks: duration }),
                    trimEnd: mediaTime({ ticks: Math.max(0, item.sourceDuration - start - duration) }),
                    params: { ...item.params, volume: Math.round(volume * 10) / 10, fadeOut: MUSIC_FADE_OUT_SECONDS },
                  };
                }),
              },
        ),
      },
    };
  }
  if (timed.narration) {
    const placed = insertMedia(project, editorMedia(timed.narration), 0);
    project = {
      ...placed.project,
      tracks: {
        ...placed.project.tracks,
        audio: placed.project.tracks.audio.map((track) => (track.id === placed.ref.trackId ? { ...track, name: 'Narration' } : track)),
      },
    };
  }
  return project;
}
