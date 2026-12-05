/**
 * The agent's commands that use this machine: the local speech engine
 * (`/transcribe` with word timings), local TTS (`/generate`), the beat grid
 * (`/promo/beats`) and the desktop app's sandboxed HTML scene renderer. Each
 * is the same path the editor's own buttons use; none of them leaves the
 * machine.
 */
import { apiFetch, apiJson } from '@/lib/api/client';
import { listProfiles } from '@/lib/api/profiles';
import { getBridge } from '@/components/bridge';
import { mixdownForSpeech } from '../engine';
import { SHAPE_SIZE, type EditorMedia, type EditorProject, type ElementRef } from '../project';
import { ToolError, type AgentServices, type TranscriptSegment } from './tools';
import { httpImages, httpKits } from './kit';

async function uploadMedia(file: File): Promise<EditorMedia> {
  const body = new FormData();
  body.set('file', file);
  return apiJson<EditorMedia>('/promo/media', { method: 'POST', body });
}

/** The project with only one clip left, so its sound is transcribed on the timeline's clock. */
function onlyClip(project: EditorProject, ref: ElementRef): EditorProject {
  const keep = <T extends { id: string; elements: { id: string }[] }>(track: T): T => ({
    ...track,
    elements: track.id === ref.trackId ? track.elements.filter((element) => element.id === ref.elementId) : [],
  });
  return {
    ...project,
    tracks: { main: keep(project.tracks.main), overlay: project.tracks.overlay.map(keep), audio: project.tracks.audio.map(keep) },
  };
}

export function createAgentServices(options: {
  exportVideo: AgentServices['exportVideo'];
  language: () => string;
  confirmImage: NonNullable<AgentServices['confirmImage']>;
}): AgentServices {
  return {
    kits: httpKits,
    images: httpImages,
    confirmImage: options.confirmImage,
    aiMedia: new Set(),
    async transcribe(project, clip) {
      const sound = await mixdownForSpeech(clip ? onlyClip(project, clip) : project);
      if (!sound) throw new ToolError('no_sound');
      const body = new FormData();
      body.set('audio', new File([sound.wav], 'mix.wav', { type: 'audio/wav' }));
      body.set('mode', 'accurate');
      body.set('words', '1');
      const result = await apiJson<{ segments?: TranscriptSegment[] }>('/transcribe', { method: 'POST', body });
      return result.segments ?? [];
    },
    async speak(text, { voice, language, speed }) {
      const body = new FormData();
      body.set('text', text);
      if (voice) body.set('profile_id', voice);
      body.set('language', language || options.language());
      if (speed) body.set('speed', String(speed));
      const response = await apiFetch('/generate', { method: 'POST', body });
      const blob = await response.blob();
      const name = `voice-${text.trim().slice(0, 24).replace(/[^\p{L}\p{N}]+/gu, '-') || 'line'}.wav`;
      return uploadMedia(new File([blob], name, { type: blob.type || 'audio/wav' }));
    },
    async voices() {
      const profiles = await listProfiles();
      return profiles.map((profile) => ({ id: profile.id, name: profile.name, language: (profile as { language?: string | null }).language ?? null }));
    },
    beats: (mediaId) => apiJson<{ period: number; phase: number }>(`/promo/beats/${encodeURIComponent(mediaId)}`),
    async saveScene(scene) {
      const bridge = getBridge();
      if (!bridge) throw new ToolError('scenes_desktop_only');
      const result = await bridge.promo.scenes.save({ ...scene, id: null, assets: [] });
      if (!result.ok) throw new ToolError('scene_refused', [result.code, ...(result.problems ?? []).map((problem) => problem.code)].join(', '));
      const preview = await bridge.promo.scenes.preview({ scene: result.scene, ...SHAPE_SIZE.vertical, mode: 'overlay' });
      return { id: result.scene.id!, problems: preview.ok ? preview.problems.map((problem) => problem.code) : [preview.code] };
    },
    async renderScene(id, shape, project) {
      const bridge = getBridge();
      if (!bridge) throw new ToolError('scenes_desktop_only');
      // The renderer is downloaded only when the user turns it on (Promo page); never from here.
      const browser = await bridge.promo.browserState();
      if (browser.state !== 'ready') throw new ToolError('scene_renderer_not_installed', 'turn on animated titles on the Promo video page first');
      const scene = await bridge.promo.scenes.get(id);
      if (!scene) throw new ToolError('not_found', 'no such scene');
      const result = await bridge.promo.scenes.render({ scene, ...SHAPE_SIZE[project.shape], mode: shape }, project.fps);
      if (!result.ok) throw new ToolError('scene_render_failed', result.code);
      return { ...result.media, has_audio: false };
    },
    exportVideo: options.exportVideo,
  };
}
