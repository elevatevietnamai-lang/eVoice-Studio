/**
 * What the agent sees of a project: a compact JSON summary in seconds, with
 * every id it can act on. This (plus the user's request and tool results) is
 * all that is sent to the LLM provider; media files themselves never are.
 */
import type { TimelineElement, TimelineTrack } from '@/lib/opencut/vendor/timeline/types';
import { SHAPE_SIZE, allTracks, markersOf, projectSeconds, secondsOf, type EditorProject } from '../project';
import { transitionOf } from '../transitions';
import { TITLE_PARAM } from '../title-input';

const MAX_CLIPS = 300;
const MAX_TEXT = 200;

const round = (value: number) => Math.round(value * 1000) / 1000;

function clipView(element: TimelineElement) {
  const view: Record<string, unknown> = {
    id: element.id,
    type: element.type,
    name: element.name.slice(0, 80),
    start: round(secondsOf(element.startTime)),
    end: round(secondsOf(element.startTime + element.duration)),
  };
  if ('mediaId' in element) view.media_id = element.mediaId;
  if (element.sourceDuration != null) view.source_start = round(secondsOf(element.trimStart));
  if (element.type === 'text') view.text = String(element.params.content ?? '').slice(0, MAX_TEXT);
  if ('retime' in element && element.retime) view.speed = element.retime.rate;
  const transition = transitionOf(element);
  if (transition) view.transition_out = { type: transition.type, duration: transition.seconds };
  if (typeof element.params[TITLE_PARAM] === 'string') view.animated_title = true;
  if (element.params.duck === true) view.ducks_under_voice = true;
  if (typeof element.params.volume === 'number' && element.params.volume !== 0) view.volume_db = element.params.volume;
  if (element.animations && Object.keys(element.animations).length) view.keyframed = Object.keys(element.animations);
  return view;
}

function trackView(track: TimelineTrack, role: string) {
  return {
    id: track.id,
    role,
    kind: track.type,
    name: track.name,
    clips: track.elements.map(clipView),
  };
}

export function projectView(project: EditorProject, revision: number) {
  const tracks = [
    ...project.tracks.overlay.map((track) => trackView(track, 'overlay')),
    trackView(project.tracks.main, 'main'),
    ...project.tracks.audio.map((track) => trackView(track, 'audio')),
  ];
  let budget = MAX_CLIPS;
  for (const track of tracks) {
    if (track.clips.length > budget) track.clips = track.clips.slice(0, Math.max(0, budget));
    budget -= track.clips.length;
  }
  const size = SHAPE_SIZE[project.shape];
  return {
    revision,
    name: project.name,
    shape: project.shape,
    width: size.width,
    height: size.height,
    fps: project.fps,
    background: project.background,
    length: round(projectSeconds(project)),
    clip_count: allTracks(project).reduce((sum, track) => sum + track.elements.length, 0),
    markers: markersOf(project).map((marker) => ({ id: marker.id, time: round(marker.time) })),
    tracks,
    media: project.media.map((media) => ({
      id: media.id,
      kind: media.kind,
      name: media.name.slice(0, 80),
      duration: media.duration,
      width: media.width,
      height: media.height,
    })),
  };
}

/** A short account of what an edit changes, for dry runs and the panel. */
export function describeChange(before: EditorProject, after: EditorProject) {
  const index = (project: EditorProject) => {
    const map = new Map<string, string>();
    for (const track of allTracks(project))
      for (const element of track.elements) map.set(element.id, `${track.id}|${JSON.stringify(element)}`);
    return map;
  };
  const a = index(before);
  const b = index(after);
  const added = [...b.keys()].filter((id) => !a.has(id));
  const removed = [...a.keys()].filter((id) => !b.has(id));
  const changed = [...b.keys()].filter((id) => a.has(id) && a.get(id) !== b.get(id));
  return {
    added,
    removed,
    changed,
    length_before: round(projectSeconds(before)),
    length_after: round(projectSeconds(after)),
  };
}
