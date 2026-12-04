/**
 * The editor's Tool API: JSON commands over the project, run in the renderer
 * (which holds the project). The agent never touches the UI; it reads the
 * project with `project.get`, then writes with commands that carry the
 * revision it saw (`expected_revision`) and can be tried first with
 * `dry_run`. A write made against an older revision is refused, so an edit
 * the user made meanwhile is never overwritten by a stale plan.
 *
 * Commands that need the machine (speech, beats, scenes, export) go through
 * `AgentServices`, so tests run them with fakes and nothing here talks to
 * the network directly.
 */
import type { AnimationPath } from '@/lib/opencut/vendor/animation/types';
import { MAIN_TRACK_ID, SHAPE_SIZE, allTracks, findMedia, projectSeconds, secondsOf, type EditorMedia, type EditorProject, type ElementRef } from '../project';
import {
  addCaptions,
  addMarker,
  addText,
  copyElements,
  deleteElement,
  deleteSide,
  pasteElements,
  removeMarker,
  rippleDeleteElements,
  insertMedia,
  moveElement,
  setKeyframe,
  setParam,
  setTransition,
  splitElement,
  trimElement,
  type CaptionSegment,
} from '../timeline-ops';
import { MAX_TRANSITION_SECONDS, TRANSITIONS } from '../transitions';
import { DEFAULT_FILLERS, alignToBeats, keepRanges, speechKeepRanges, type Range, type TimedWord } from './cuts';
import { describeChange, projectView } from './view';
import { kitBrief, projectDescriptor, type ImagePreview, type ImageSource, type KitProvider } from './kit';
import { fitText, textScale } from '../text-fit';

export interface TranscriptSegment extends CaptionSegment {
  words?: TimedWord[];
}

/** A custom HTML scene, as the Promo scene runtime takes it. */
export interface SceneInput {
  name: string;
  html: string;
  css: string;
  js: string;
  duration: number;
  params: { key: string; type: 'text' | 'color' | 'image'; label: string; value: string }[];
}

export interface AgentServices {
  /** The project's sound (or one clip's) through the local speech engine, with word timings when it has them. */
  transcribe(project: EditorProject, clip?: ElementRef): Promise<TranscriptSegment[]>;
  /** Local TTS: an uploaded audio file of `text` in the given voice. */
  speak(text: string, options: { voice?: string; language?: string; speed?: number }): Promise<EditorMedia>;
  voices(): Promise<{ id: string; name: string; language?: string | null }[]>;
  beats(mediaId: string): Promise<{ period: number; phase: number }>;
  /** Saves a scene after the scene checks (no URLs, timers or unknown fonts). */
  saveScene(scene: SceneInput): Promise<{ id: string; problems: string[] }>;
  renderScene(id: string, shape: 'overlay' | 'shot', project: EditorProject): Promise<EditorMedia>;
  /** Exports with the user's save dialog; resolves whether a file was saved. */
  exportVideo(project: EditorProject): Promise<{ saved: boolean }>;
  /** Channel Kits (docs/electron-channel-kit.md); absent in builds without them. */
  kits?: KitProvider;
  /** The image source the user picked in Settings; absent when there is none. */
  images?: ImageSource;
  /** Asks the user before an image prompt leaves for the image source. */
  confirmImage?(preview: ImagePreview): Promise<boolean>;
  /** Media made by an image source in this session, so kit checks see AI content. */
  aiMedia?: Set<string>;
}

export class ToolError extends Error {
  constructor(readonly code: string, readonly detail?: string) {
    super(detail ? `${code}: ${detail}` : code);
  }
}

export interface ToolContext {
  /** The project as it is now, and its revision. */
  current(): { project: EditorProject; revision: number };
  /** Applies a written project; returns the new revision. */
  commit(project: EditorProject): number;
  services: AgentServices;
  /**
   * Revisions this agent turn produced itself. A write that names an earlier
   * revision is still current when every change since is in here (several
   * calls sent at once all carry the revision their batch started from);
   * any change the user made in between makes it stale.
   */
  own?: ReadonlySet<number>;
}

/** Whether a write made against `expected` may apply to the project at `revision`. */
export function isCurrent(expected: number, revision: number, own?: ReadonlySet<number>): boolean {
  if (expected === revision) return true;
  if (!own || !Number.isInteger(expected) || expected > revision) return false;
  for (let next = expected + 1; next <= revision; next++) if (!own.has(next)) return false;
  return true;
}

type Args = Record<string, unknown>;

interface ToolSpec {
  name: string;
  description: string;
  /** JSON Schema of the command's own arguments (expected_revision and dry_run are added for writes). */
  properties: Record<string, unknown>;
  required?: string[];
  /** Reads only: no revision, no dry run. */
  read?: true;
  /**
   * Computes the written project. With `dry` set, a command that would use
   * the machine (speech, scenes) must not: it describes what it would do.
   */
  run(args: Args, project: EditorProject, ctx: ToolContext, dry: boolean): Promise<{ project?: EditorProject; result?: unknown }>;
}

// ── argument helpers ──────────────────────────────────────────────────────────

function num(args: Args, key: string, options: { min?: number; max?: number; fallback?: number } = {}): number {
  const raw = args[key];
  if (raw === undefined || raw === null) {
    if (options.fallback !== undefined) return options.fallback;
    throw new ToolError('bad_args', `${key} is required`);
  }
  const value = typeof raw === 'string' ? Number(raw) : raw;
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new ToolError('bad_args', `${key} must be a number`);
  if (options.min !== undefined && value < options.min) throw new ToolError('bad_args', `${key} must be at least ${options.min}`);
  if (options.max !== undefined && value > options.max) throw new ToolError('bad_args', `${key} must be at most ${options.max}`);
  return value;
}

function str(args: Args, key: string, options: { max?: number; fallback?: string } = {}): string {
  const raw = args[key];
  if (raw === undefined || raw === null || raw === '') {
    if (options.fallback !== undefined) return options.fallback;
    throw new ToolError('bad_args', `${key} is required`);
  }
  if (typeof raw !== 'string') throw new ToolError('bad_args', `${key} must be text`);
  return options.max ? raw.slice(0, options.max) : raw;
}

function pick<T extends string>(args: Args, key: string, allowed: readonly T[], fallback?: T): T {
  const raw = args[key] ?? fallback;
  if (typeof raw !== 'string' || !allowed.includes(raw as T))
    throw new ToolError('bad_args', `${key} must be one of ${allowed.join(', ')}`);
  return raw as T;
}

function clipRef(project: EditorProject, args: Args, key = 'clip_id'): ElementRef {
  const id = str(args, key);
  for (const track of allTracks(project))
    if (track.elements.some((element) => element.id === id)) return { trackId: track.id, elementId: id };
  // Models often pass the media id; it names the clip when exactly one clip uses that file.
  const using = allTracks(project).flatMap((track) =>
    track.elements.filter((element) => 'mediaId' in element && element.mediaId === id).map((element) => ({ trackId: track.id, elementId: element.id })),
  );
  if (using.length === 1) return using[0];
  throw new ToolError(
    'not_found',
    using.length ? `media ${id} is used by ${using.length} clips: pass one of their clip ids (${using.map((ref) => ref.elementId).join(', ')})` : `no clip ${id}: use a clip id from project.get`,
  );
}

function clipRefs(project: EditorProject, args: Args): ElementRef[] {
  const ids = args.clip_ids;
  if (!Array.isArray(ids) || !ids.length || ids.length > 200) throw new ToolError('bad_args', 'clip_ids must list 1–200 clip ids');
  const refs = ids.map((id) => clipRef(project, { clip_id: id }));
  return refs.filter((ref, index) => refs.findIndex((other) => other.elementId === ref.elementId) === index);
}

function element(project: EditorProject, ref: ElementRef) {
  const track = allTracks(project).find((item) => item.id === ref.trackId)!;
  return track.elements.find((item) => item.id === ref.elementId)!;
}

/**
 * Re-fits a text clip to the frame after its text, size or scale changed:
 * wrapped at word boundaries, shrunk only when one word is still too wide.
 */
async function fitTextClip(project: EditorProject, ref: ElementRef): Promise<{ project: EditorProject; fit?: Record<string, unknown> }> {
  const clip = element(project, ref);
  if (clip.type !== 'text') return { project };
  const params = clip.params;
  const input = {
    content: String(params.content ?? ''),
    fontSize: typeof params.fontSize === 'number' ? params.fontSize : 7,
    fontFamily: String(params.fontFamily ?? ''),
    fontWeight: params.fontWeight === 'normal' ? ('normal' as const) : ('bold' as const),
    fontStyle: params.fontStyle === 'italic' ? ('italic' as const) : ('normal' as const),
    letterSpacing: typeof params.letterSpacing === 'number' ? params.letterSpacing : undefined,
    lineHeight: typeof params.lineHeight === 'number' ? params.lineHeight : undefined,
  };
  // Measure the real font, not the fallback a not-yet-loaded face would give.
  await globalThis.document?.fonts?.load(`${input.fontWeight} 32px "${input.fontFamily}"`).catch(() => undefined);
  const fitted = fitText(input, SHAPE_SIZE[project.shape], textScale(clip));
  let next = project;
  if (fitted.content !== input.content) next = setParam(next, ref, 'content', fitted.content);
  if (fitted.fontSize !== input.fontSize) next = setParam(next, ref, 'fontSize', fitted.fontSize);
  if (next === project) return { project };
  return { project: next, fit: { font_size: fitted.fontSize, lines: fitted.lines, note: 'resized to fit the frame width' } };
}

const seconds = { type: 'number', description: 'Seconds on the timeline.' };
const clipId = { type: 'string', description: 'A clip id from project.get.' };

/** Keyframe properties the agent may animate, with the params they write. */
const KEYFRAME_PROPERTIES: Record<string, AnimationPath[]> = {
  position_x: ['transform.positionX'],
  position_y: ['transform.positionY'],
  scale: ['transform.scaleX', 'transform.scaleY'],
  rotate: ['transform.rotate'],
  opacity: ['opacity'],
  volume: ['volume'],
};

// ── the commands ──────────────────────────────────────────────────────────────

const TOOLS: ToolSpec[] = [
  {
    name: 'project.get',
    description:
      'Read the project: format, length, every track and clip (ids, times in seconds, text) and the media it uses, plus the current revision. Call it first and after edits to confirm them.',
    properties: {},
    read: true,
    run: async (_args, project, ctx) => ({ result: projectView(project, ctx.current().revision) }),
  },
  {
    name: 'clip.add',
    description: 'Put a media file on the timeline. Main-track clips play one after another; overlay clips sit above them; audio goes on an audio track.',
    properties: {
      media_id: { type: 'string' },
      start: seconds,
      placement: { type: 'string', enum: ['main', 'overlay'] },
      duration: { type: 'number', description: 'Seconds to show; stills default to 3.' },
    },
    required: ['media_id'],
    run: async (args, project) => {
      const media = findMedia(project, str(args, 'media_id'));
      if (!media) throw new ToolError('not_found', 'no such media');
      const start = num(args, 'start', { min: 0, fallback: media.kind === 'audio' ? 0 : projectSeconds(project) });
      const placed = insertMedia(project, media, start, pick(args, 'placement', ['main', 'overlay'] as const, 'main'));
      let next = placed.project;
      if (args.duration !== undefined) {
        const clip = element(next, placed.ref);
        next = trimElement(next, placed.ref, 'end', secondsOf(clip.startTime) + num(args, 'duration', { min: 0.1 }));
      }
      return { project: next, result: { clip_id: placed.ref.elementId, track_id: placed.ref.trackId } };
    },
  },
  {
    name: 'clip.move',
    description: 'Move a clip to start at a time, optionally onto another compatible track.',
    properties: { clip_id: clipId, start: seconds, track_id: { type: 'string' } },
    required: ['clip_id', 'start'],
    run: async (args, project) => {
      const ref = clipRef(project, args);
      const moved = moveElement(project, ref, num(args, 'start', { min: 0 }), typeof args.track_id === 'string' ? args.track_id : ref.trackId);
      return { project: moved.project, result: { clip_id: moved.ref.elementId, track_id: moved.ref.trackId } };
    },
  },
  {
    name: 'clip.trim',
    description: 'Move the start or end edge of a clip to a timeline time (trims or reveals source).',
    properties: { clip_id: clipId, edge: { type: 'string', enum: ['start', 'end'] }, time: seconds },
    required: ['clip_id', 'edge', 'time'],
    run: async (args, project) => ({
      project: trimElement(project, clipRef(project, args), pick(args, 'edge', ['start', 'end']), num(args, 'time', { min: 0 })),
    }),
  },
  {
    name: 'clip.split',
    description: 'Split a clip in two at a timeline time; returns the right-hand part.',
    properties: { clip_id: clipId, time: seconds },
    required: ['clip_id', 'time'],
    run: async (args, project) => {
      const split = splitElement(project, clipRef(project, args), num(args, 'time', { min: 0 }));
      if (split.project === project) throw new ToolError('bad_args', 'time is not inside the clip');
      return { project: split.project, result: { right_clip_id: split.ref.elementId } };
    },
  },
  {
    name: 'clip.delete',
    description: 'Delete a clip. On the main track the clips after it close the gap.',
    properties: { clip_id: clipId },
    required: ['clip_id'],
    run: async (args, project) => ({ project: deleteElement(project, clipRef(project, args)) }),
  },
  {
    name: 'clip.ripple_delete',
    description: 'Delete clips and close the gaps they leave on their tracks (later clips on the same track move left).',
    properties: { clip_ids: { type: 'array', items: clipId } },
    required: ['clip_ids'],
    run: async (args, project) => ({ project: rippleDeleteElements(project, clipRefs(project, args)) }),
  },
  {
    name: 'clip.delete_side',
    description: 'Delete the part of each clip left or right of a timeline time (clips the time does not cross are left alone).',
    properties: { clip_ids: { type: 'array', items: clipId }, time: seconds, side: { type: 'string', enum: ['left', 'right'] } },
    required: ['clip_ids', 'time', 'side'],
    run: async (args, project) => {
      const result = deleteSide(project, clipRefs(project, args), num(args, 'time', { min: 0 }), pick(args, 'side', ['left', 'right']));
      if (result.project === project) throw new ToolError('bad_args', 'time is not inside any of the clips');
      return { project: result.project, result: { playhead: result.playhead } };
    },
  },
  {
    name: 'clip.duplicate',
    description: 'Copy clips to a timeline time, keeping their spacing. Main-track clips are inserted there; others land on a free track.',
    properties: { clip_ids: { type: 'array', items: clipId }, time: seconds },
    required: ['clip_ids', 'time'],
    run: async (args, project) => {
      const board = copyElements(project, clipRefs(project, args))!;
      const pasted = pasteElements(project, board, num(args, 'time', { min: 0 }));
      return { project: pasted.project, result: { clip_ids: pasted.refs.map((ref) => ref.elementId) } };
    },
  },
  {
    name: 'marker.add',
    description: 'Put a marker on the ruler at a timeline time (a beat, a cue to come back to).',
    properties: { time: seconds },
    required: ['time'],
    run: async (args, project) => {
      const added = addMarker(project, num(args, 'time', { min: 0 }));
      return { project: added.project, result: { marker_id: added.id } };
    },
  },
  {
    name: 'marker.remove',
    description: 'Remove a marker by its id from project.get.',
    properties: { marker_id: { type: 'string' } },
    required: ['marker_id'],
    run: async (args, project) => {
      const next = removeMarker(project, str(args, 'marker_id'));
      if (next === project) throw new ToolError('not_found', 'no such marker');
      return { project: next };
    },
  },
  {
    name: 'clip.keep_ranges',
    description: 'Keep only these stretches (timeline seconds) of one clip; the rest is cut out. For highlights and long-to-short.',
    properties: {
      clip_id: clipId,
      ranges: { type: 'array', items: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2 } },
    },
    required: ['clip_id', 'ranges'],
    run: async (args, project) => {
      const raw = Array.isArray(args.ranges) ? args.ranges : [];
      const ranges = raw
        .filter((item): item is [number, number] => Array.isArray(item) && item.length === 2 && item.every((v) => typeof v === 'number'))
        .slice(0, 200) as Range[];
      if (!ranges.length) throw new ToolError('bad_args', 'ranges is empty');
      const result = keepRanges(project, clipRef(project, args), ranges);
      return { project: result.project, result: { kept_clip_ids: result.kept.map((ref) => ref.elementId) } };
    },
  },
  {
    name: 'keyframe.set',
    description: 'Set a keyframe on a clip at a timeline time. scale is 1 for the fitted size; position is pixels from the frame centre; opacity 0–1; volume in dB.',
    properties: {
      clip_id: clipId,
      property: { type: 'string', enum: Object.keys(KEYFRAME_PROPERTIES) },
      time: seconds,
      value: { type: 'number' },
    },
    required: ['clip_id', 'property', 'time', 'value'],
    run: async (args, project) => {
      const ref = clipRef(project, args);
      const paths = KEYFRAME_PROPERTIES[pick(args, 'property', Object.keys(KEYFRAME_PROPERTIES))];
      const time = num(args, 'time', { min: 0 });
      const value = num(args, 'value');
      let next = project;
      for (const path of paths) next = setKeyframe(next, ref, path, time, value);
      if (paths.includes('transform.scaleX')) {
        const fitted = await fitTextClip(next, ref);
        return { project: fitted.project, ...(fitted.fit ? { result: fitted.fit } : {}) };
      }
      return { project: next };
    },
  },
  {
    name: 'transition.set',
    description: 'Set the transition from a main-track clip into the next one ("none" removes it).',
    properties: {
      clip_id: clipId,
      type: { type: 'string', enum: [...TRANSITIONS] },
      duration: { type: 'number', description: `Seconds, at most ${MAX_TRANSITION_SECONDS}.` },
    },
    required: ['clip_id', 'type'],
    run: async (args, project) => {
      const ref = clipRef(project, args);
      if (ref.trackId !== MAIN_TRACK_ID) throw new ToolError('bad_args', 'transitions are only between main-track clips');
      return {
        project: setTransition(project, ref, pick(args, 'type', TRANSITIONS), num(args, 'duration', { min: 0.1, max: MAX_TRANSITION_SECONDS, fallback: 0.5 })),
      };
    },
  },
  {
    name: 'text.add',
    description:
      'Add a text title. position_y is pixels from the frame centre (negative is up). Long text is wrapped, and shrunk if one word is too wide, so it stays inside the frame; the result gives the size used.',
    properties: {
      text: { type: 'string' },
      start: seconds,
      duration: { type: 'number' },
      position_y: { type: 'number' },
      font_size: { type: 'number', description: 'Relative size; 7 is a headline, 3 a caption.' },
      color: { type: 'string', description: '#rrggbb' },
    },
    required: ['text', 'start'],
    run: async (args, project) => {
      const placed = addText(project, num(args, 'start', { min: 0 }), str(args, 'text', { max: 300 }));
      let next = placed.project;
      if (args.duration !== undefined) {
        const clip = element(next, placed.ref);
        next = trimElement(next, placed.ref, 'end', secondsOf(clip.startTime) + num(args, 'duration', { min: 0.2, max: 600 }));
      }
      if (args.position_y !== undefined) next = setParam(next, placed.ref, 'transform.positionY', num(args, 'position_y'));
      if (args.font_size !== undefined) next = setParam(next, placed.ref, 'fontSize', num(args, 'font_size', { min: 1, max: 30 }));
      if (typeof args.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(args.color)) next = setParam(next, placed.ref, 'color', args.color);
      const fitted = await fitTextClip(next, placed.ref);
      return { project: fitted.project, result: { clip_id: placed.ref.elementId, ...fitted.fit } };
    },
  },
  {
    name: 'caption.generate',
    description: "Transcribe the project's speech with the local speech engine and add captions on their own track.",
    properties: {},
    run: async (_args, project, ctx, dry) => {
      if (dry) return { result: { would: 'transcribe the sound locally and add one caption per phrase' } };
      const segments = await ctx.services.transcribe(project);
      const timed = segments.filter((segment) => segment.start !== null && segment.text.trim());
      if (!timed.length) throw new ToolError('no_speech');
      return { project: addCaptions(project, timed, SHAPE_SIZE[project.shape]), result: { captions: timed.length } };
    },
  },
  {
    name: 'audio.duck',
    description: 'Make an audio or video clip (usually music) drop in volume while other sound such as a voice plays.',
    properties: { clip_id: clipId, enabled: { type: 'boolean' } },
    required: ['clip_id'],
    run: async (args, project) => {
      const ref = clipRef(project, args);
      const clip = element(project, ref);
      if (clip.type !== 'audio' && clip.type !== 'video') throw new ToolError('bad_args', 'only sound clips duck');
      return { project: setParam(project, ref, 'duck', args.enabled !== false) };
    },
  },
  {
    name: 'scene.create',
    description:
      'Save a custom animated HTML scene (HTML, CSS, optional JS). It must follow the scene rules in the system prompt (motion, bundled libraries, fonts, sizes); a scene that breaks one is refused. Text/color params are {{key}} placeholders. Returns scene_id for scene.render.',
    properties: {
      name: { type: 'string' },
      html: { type: 'string' },
      css: { type: 'string' },
      js: { type: 'string' },
      duration: { type: 'number' },
      params: {
        type: 'array',
        items: {
          type: 'object',
          properties: { key: { type: 'string' }, type: { type: 'string', enum: ['text', 'color'] }, label: { type: 'string' }, value: { type: 'string' } },
        },
      },
    },
    required: ['name', 'html', 'duration'],
    read: true,
    run: async (args, _project, ctx) => {
      const params = (Array.isArray(args.params) ? args.params : [])
        .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
        .slice(0, 12)
        .map((item) => ({
          key: String(item.key ?? ''),
          type: item.type === 'color' ? ('color' as const) : ('text' as const),
          label: String(item.label ?? item.key ?? '').slice(0, 40),
          value: String(item.value ?? '').slice(0, 200),
        }));
      const saved = await ctx.services.saveScene({
        name: str(args, 'name', { max: 60 }),
        html: str(args, 'html', { max: 200_000 }),
        css: str(args, 'css', { fallback: '', max: 200_000 }),
        js: str(args, 'js', { fallback: '', max: 200_000 }),
        duration: num(args, 'duration', { min: 1, max: 60 }),
        params,
      });
      return { result: { scene_id: saved.id, problems: saved.problems } };
    },
  },
  {
    name: 'scene.render',
    description: 'Render a saved scene offline and place it: as an overlay over the video, or as a full-frame shot on the main track.',
    properties: { scene_id: { type: 'string' }, start: seconds, as: { type: 'string', enum: ['overlay', 'shot'] } },
    required: ['scene_id'],
    run: async (args, project, ctx, dry) => {
      const as = pick(args, 'as', ['overlay', 'shot'], 'overlay');
      const start = num(args, 'start', { min: 0, fallback: as === 'shot' ? projectSeconds(project) : 0 });
      if (dry) return { result: { would: `render scene ${str(args, 'scene_id')} and place it at ${start}s as ${as}` } };
      const media = await ctx.services.renderScene(str(args, 'scene_id'), as, project);
      const placed = insertMedia(project, { ...media, has_audio: false }, start, as === 'shot' ? 'main' : 'overlay');
      return { project: placed.project, result: { clip_id: placed.ref.elementId, media_id: media.id, duration: media.duration } };
    },
  },
  {
    name: 'voices.list',
    description: "List the user's saved voices (including cloned ones) for tts.speak.",
    properties: {},
    read: true,
    run: async (_args, _project, ctx) => ({ result: { voices: (await ctx.services.voices()).slice(0, 100) } }),
  },
  {
    name: 'tts.speak',
    description: 'Speak text with the local eVoice TTS engine and place the narration on an audio track.',
    properties: {
      text: { type: 'string' },
      start: seconds,
      voice_id: { type: 'string', description: 'From voices.list; omit for the default voice.' },
      language: { type: 'string', description: 'Language code, e.g. en, vi.' },
      speed: { type: 'number' },
    },
    required: ['text'],
    run: async (args, project, ctx, dry) => {
      const text = str(args, 'text', { max: 4000 });
      const start = num(args, 'start', { min: 0, fallback: 0 });
      if (dry) return { result: { would: `speak ${text.length} characters locally at ${start}s` } };
      const media = await ctx.services.speak(text, {
        voice: typeof args.voice_id === 'string' ? args.voice_id : undefined,
        language: typeof args.language === 'string' ? args.language : undefined,
        speed: args.speed === undefined ? undefined : num(args, 'speed', { min: 0.5, max: 2 }),
      });
      const placed = insertMedia(project, media, start);
      return { project: placed.project, result: { clip_id: placed.ref.elementId, media_id: media.id, duration: media.duration } };
    },
  },
  {
    name: 'beats.detect',
    description: 'Find the beat grid of a music file: period (seconds per beat) and phase (first beat).',
    properties: { media_id: { type: 'string' } },
    required: ['media_id'],
    read: true,
    run: async (args, project, ctx) => {
      const media = findMedia(project, str(args, 'media_id'));
      if (!media || media.kind === 'image') throw new ToolError('not_found', 'no such sound');
      const grid = await ctx.services.beats(media.id);
      return { result: { period: grid.period, phase: grid.phase, bpm: grid.period > 0 ? Math.round(60 / grid.period) : null } };
    },
  },
  {
    name: 'beats.align',
    description: 'Move every cut between main-track clips onto the beat grid (from beats.detect), every beats_per_cut beats.',
    properties: { period: { type: 'number' }, phase: { type: 'number' }, beats_per_cut: { type: 'number' } },
    required: ['period'],
    run: async (args, project) => ({
      project: alignToBeats(project, num(args, 'period', { min: 0.2, max: 4 }), num(args, 'phase', { min: 0, fallback: 0 }), num(args, 'beats_per_cut', { min: 1, max: 16, fallback: 1 })),
    }),
  },
  {
    name: 'speech.transcript',
    description: "Read what is said (local speech engine): sentences with their timeline times, for picking highlights. Pass clip_id for one clip, or nothing for the whole project's sound.",
    properties: { clip_id: clipId },
    read: true,
    run: async (args, project, ctx) => {
      const ref = args.clip_id === undefined ? undefined : clipRef(project, args);
      const segments = await ctx.services.transcribe(project, ref);
      return {
        result: {
          segments: segments
            .filter((segment) => segment.start !== null && segment.text.trim())
            .slice(0, 400)
            .map((segment) => ({ start: segment.start, end: segment.end, text: segment.text.slice(0, 400) })),
        },
      };
    },
  },
  {
    name: 'speech.cut_fillers',
    description: 'Talking-head cut: transcribe one clip with the local speech engine and cut filler words and long pauses using per-word timings.',
    properties: {
      clip_id: clipId,
      fillers: { type: 'array', items: { type: 'string' }, description: 'Extra filler words to remove.' },
      max_pause: { type: 'number', description: 'Pauses longer than this many seconds are shortened (default 0.6).' },
    },
    required: ['clip_id'],
    run: async (args, project, ctx, dry) => {
      const ref = clipRef(project, args);
      const clip = element(project, ref);
      if (clip.type !== 'video' && clip.type !== 'audio') throw new ToolError('bad_args', 'only clips with sound');
      if (dry) return { result: { would: 'transcribe this clip locally and cut fillers and long pauses' } };
      const segments = await ctx.services.transcribe(project, ref);
      const words = segments.flatMap((segment) => segment.words ?? []);
      if (!words.length) throw new ToolError('no_word_timings', 'the speech engine returned no per-word timings');
      const extra = Array.isArray(args.fillers) ? args.fillers.filter((item): item is string => typeof item === 'string').slice(0, 50) : [];
      const ranges = speechKeepRanges(words, {
        fillers: extra.length ? [...extra, ...DEFAULT_FILLERS] : undefined,
        maxPause: num(args, 'max_pause', { min: 0.2, max: 5, fallback: 0.6 }),
      });
      if (!ranges.length) throw new ToolError('no_speech');
      const before = secondsOf(clip.duration);
      const result = keepRanges(project, ref, ranges);
      return { project: result.project, result: { kept_clip_ids: result.kept.map((item) => item.elementId), removed_seconds: Math.round((before - ranges.reduce((sum, [a, b]) => sum + b - a, 0)) * 100) / 100 } };
    },
  },
  {
    name: 'kit.list',
    description: "List the user's Channel Kits (brand rules: colours, fonts, voice, formats).",
    properties: {},
    read: true,
    run: async (_args, _project, ctx) => {
      if (!ctx.services.kits) throw new ToolError('unavailable', 'no Channel Kits in this build');
      return { result: { kits: (await ctx.services.kits.list()).slice(0, 50) } };
    },
  },
  {
    name: 'kit.get',
    description: 'Read a Channel Kit before writing a script or building scenes: palette, fonts, brand voice, characters, CTAs, formats, captions and legal lines. Use only its colours and fonts.',
    properties: { kit_id: { type: 'string' } },
    required: ['kit_id'],
    read: true,
    run: async (args, _project, ctx) => {
      if (!ctx.services.kits) throw new ToolError('unavailable', 'no Channel Kits in this build');
      return { result: kitBrief(await ctx.services.kits.get(str(args, 'kit_id'))) };
    },
  },
  {
    name: 'kit.check',
    description: 'Check the project against a Channel Kit (colours, fonts, safe area, CTA, disclaimer, AI label, voice). Fix what it reports before export.',
    properties: { kit_id: { type: 'string' }, platform: { type: 'string', description: 'tiktok, reels, shorts or youtube' } },
    required: ['kit_id'],
    read: true,
    run: async (args, project, ctx) => {
      if (!ctx.services.kits) throw new ToolError('unavailable', 'no Channel Kits in this build');
      const descriptor = projectDescriptor(project, { platform: typeof args.platform === 'string' ? args.platform : null, aiMedia: ctx.services.aiMedia });
      return { result: await ctx.services.kits.check(str(args, 'kit_id'), descriptor) };
    },
  },
  {
    name: 'image.generate',
    description: "Make an illustration with the user's image source (asked first; the user sees the prompt and where it goes) and place it with a slow zoom. Without an image source, use the media, text and scenes you have.",
    properties: {
      prompt: { type: 'string' },
      kit_id: { type: 'string' },
      transparent: { type: 'boolean' },
      start: seconds,
      duration: { type: 'number' },
      placement: { type: 'string', enum: ['main', 'overlay'] },
    },
    required: ['prompt'],
    run: async (args, project, ctx, dry) => {
      const { images, confirmImage } = ctx.services;
      if (!images || !confirmImage) throw new ToolError('unavailable', 'no image source is set up');
      const shape = project.shape === 'vertical' ? 'portrait' : project.shape === 'square' ? 'square' : 'landscape';
      const request = {
        prompt: str(args, 'prompt', { max: 2000 }),
        ...(typeof args.kit_id === 'string' ? { kit_id: args.kit_id } : {}),
        transparent: args.transparent === true,
        size: shape as 'portrait' | 'square' | 'landscape',
      };
      const placement = pick(args, 'placement', ['main', 'overlay'] as const, 'main');
      const start = num(args, 'start', { min: 0, fallback: placement === 'main' ? projectSeconds(project) : 0 });
      if (dry) return { result: { would: `ask the user, then generate an image and place it at ${start}s` } };
      const preview = await images.preview(request);
      if (!(await confirmImage(preview))) throw new ToolError('declined', 'the user did not send the prompt');
      const media = await images.generate(preview, request);
      ctx.services.aiMedia?.add(media.id);
      const placed = insertMedia(project, media, start, placement);
      let next = placed.project;
      const clip = element(next, placed.ref);
      const from = secondsOf(clip.startTime);
      const length = num(args, 'duration', { min: 0.5, max: 60, fallback: 3 });
      next = trimElement(next, placed.ref, 'end', from + length);
      for (const path of KEYFRAME_PROPERTIES.scale) {
        next = setKeyframe(next, placed.ref, path, from, 1);
        next = setKeyframe(next, placed.ref, path, from + length, 1.08);
      }
      return { project: next, result: { clip_id: placed.ref.elementId, media_id: media.id } };
    },
  },
  {
    name: 'export',
    description: 'Export the finished video as MP4. The user picks where to save it.',
    properties: {},
    read: true,
    run: async (_args, project, ctx) => ({ result: await ctx.services.exportVideo(project) }),
  },
];

const BY_NAME = new Map(TOOLS.map((tool) => [tool.name, tool]));

/** OpenAI function names cannot contain dots. */
export const wireName = (name: string) => name.replace(/\./g, '_');
const BY_WIRE = new Map(TOOLS.map((tool) => [wireName(tool.name), tool]));

export const TOOL_NAMES = TOOLS.map((tool) => tool.name);

/** The commands as OpenAI-style function definitions. */
export function toolSchemas(allowed?: readonly string[]) {
  return TOOLS.filter((tool) => !allowed || allowed.includes(tool.name)).map((tool) => ({
    type: 'function' as const,
    function: {
      name: wireName(tool.name),
      description: tool.description,
      parameters: {
        type: 'object',
        properties: tool.read
          ? tool.properties
          : {
              ...tool.properties,
              expected_revision: { type: 'integer', description: 'The revision from your last project.get.' },
              dry_run: { type: 'boolean', description: 'Describe the change without making it.' },
            },
        required: tool.read ? (tool.required ?? []) : [...(tool.required ?? []), 'expected_revision'],
      },
    },
  }));
}

export interface ToolOutcome {
  ok: boolean;
  /** Dotted command name. */
  name: string;
  revision: number;
  result?: unknown;
  error?: string;
  dry_run?: boolean;
  change?: ReturnType<typeof describeChange>;
}

/** Runs one command. Never throws: refusals come back as `{ ok: false, error }`. */
export async function runTool(name: string, rawArgs: unknown, ctx: ToolContext): Promise<ToolOutcome> {
  const tool = BY_NAME.get(name) ?? BY_WIRE.get(name);
  const label = tool?.name ?? name;
  const { project, revision } = ctx.current();
  if (!tool) return { ok: false, name: label, revision, error: `unknown_command: ${name}` };
  const args: Args = rawArgs && typeof rawArgs === 'object' && !Array.isArray(rawArgs) ? (rawArgs as Args) : {};
  const dry = !tool.read && args.dry_run === true;
  try {
    if (!tool.read) {
      const expected = num(args, 'expected_revision');
      if (!isCurrent(expected, revision, ctx.own)) return { ok: false, name: label, revision, error: 'stale_revision: call project.get again' };
    }
    const outcome = await tool.run(args, project, ctx, dry);
    if (!outcome.project || outcome.project === project) return { ok: true, name: label, revision: ctx.current().revision, result: outcome.result, ...(dry ? { dry_run: true } : {}) };
    // A command that took a while (speech, a render) must still apply to the project it read.
    if (!isCurrent(revision, ctx.current().revision, ctx.own)) return { ok: false, name: label, revision: ctx.current().revision, error: 'stale_revision: the project changed meanwhile' };
    const change = describeChange(project, outcome.project);
    if (dry) return { ok: true, name: label, revision, dry_run: true, result: outcome.result, change };
    return { ok: true, name: label, revision: ctx.commit(outcome.project), result: outcome.result, change };
  } catch (cause) {
    const message = cause instanceof ToolError ? cause.message : `failed: ${cause instanceof Error ? cause.message : String(cause)}`;
    return { ok: false, name: label, revision: ctx.current().revision, error: message.slice(0, 500) };
  }
}
