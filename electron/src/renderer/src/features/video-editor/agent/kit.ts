/**
 * Channel Kits and image sources for the agent, behind two thin interfaces so
 * the agent works the same with the real backend (`/kits`, `/images`, see
 * docs/electron-channel-kit.md) and with fakes in tests. When the backend has
 * no such routes (a 404), the commands answer `unavailable` and the agent
 * carries on with the media it has.
 *
 * Generating an image sends a prompt (and maybe reference images) to the
 * image source the user picked in Settings, so it never happens without the
 * user: `confirm` shows where it goes and what is sent, and only a yes runs it.
 */
import { measureText, textScale } from '../text-fit';
import { ApiError, apiJson } from '@/lib/api/client';
import { SHAPE_SIZE, allTracks, secondsOf, type EditorMedia, type EditorProject } from '../project';
import { ToolError } from './tools';

export interface KitSummary {
  id: string;
  name: string;
  description?: string;
}

/** The parts of a kit the agent reads; the backend's kit has more. */
export interface Kit extends KitSummary {
  identity?: { palette?: { name?: string; hex: string; role?: string }[]; fonts?: { family: string; role?: string }[] };
  motion?: Record<string, unknown>;
  audio?: { brand_voice_id?: string | null } & Record<string, unknown>;
  characters?: { id: string; name: string; personality?: string; catchphrases?: string[]; voice_id?: string | null }[];
  voice_tone?: Record<string, unknown>;
  audience?: Record<string, unknown>[];
  products?: Record<string, unknown>[];
  formats?: Record<string, unknown>[];
  captions?: Record<string, unknown>;
  legal?: Record<string, unknown>;
  memory?: Record<string, unknown>[];
}

export interface KitIssue {
  clip_id: string | null;
  code: string;
  severity: 'error' | 'warning';
  detail?: unknown;
}

export interface KitProvider {
  list(): Promise<KitSummary[]>;
  get(id: string): Promise<Kit>;
  check(id: string, descriptor: ProjectDescriptor): Promise<{ ok: boolean; issues: KitIssue[] }>;
}

export interface ImagePreview {
  source_id: string;
  destination: string;
  local: boolean;
  /** The prompt as it will be sent (kit style merged in). */
  prompt: string;
  references: { id: string; name: string; url: string }[];
  estimate_seconds: number;
}

export interface ImageRequest {
  prompt: string;
  kit_id?: string;
  transparent?: boolean;
  size?: 'square' | 'portrait' | 'landscape';
}

export interface ImageSource {
  preview(request: ImageRequest): Promise<ImagePreview>;
  /** Generates with the source the preview named; resolves the new media. */
  generate(preview: ImagePreview, request: ImageRequest, signal?: AbortSignal): Promise<EditorMedia>;
}

/** What `/kits/{id}/check` reads of a project: clips with boxes in 0–1 of the frame. */
export interface ProjectDescriptor {
  platform: string | null;
  aspect: string;
  format_id: string | null;
  duration: number;
  ai_content: boolean;
  clips: {
    id: string;
    kind: 'text' | 'caption' | 'logo' | 'video' | 'image' | 'scene' | 'audio';
    start: number;
    duration: number;
    bbox?: [number, number, number, number];
    text?: string;
    font?: string;
    color?: string;
    transition?: string;
  }[];
}

const ASPECT = { vertical: '9:16', square: '1:1', landscape: '16:9' } as const;

export function projectDescriptor(
  project: EditorProject,
  options: { platform?: string | null; aiContent?: boolean; aiMedia?: ReadonlySet<string> } = {},
): ProjectDescriptor {
  const size = SHAPE_SIZE[project.shape];
  const clips: ProjectDescriptor['clips'] = [];
  for (const track of allTracks(project))
    for (const element of track.elements) {
      const start = secondsOf(element.startTime);
      const duration = secondsOf(element.duration);
      const base = { id: element.id, start, duration };
      if (element.type === 'text') {
        const params = element.params;
        // The measured block, so a check sees text that runs off the frame.
        const block = measureText(
          {
            content: String(params.content ?? ''),
            fontSize: typeof params.fontSize === 'number' ? params.fontSize : 5,
            fontFamily: String(params.fontFamily ?? ''),
            fontWeight: params.fontWeight === 'normal' ? 'normal' : 'bold',
            fontStyle: params.fontStyle === 'italic' ? 'italic' : 'normal',
            letterSpacing: typeof params.letterSpacing === 'number' ? params.letterSpacing : undefined,
            lineHeight: typeof params.lineHeight === 'number' ? params.lineHeight : undefined,
          },
          size,
        );
        const scale = textScale(element);
        const width = block.width * scale;
        const height = block.height * scale;
        const x = 0.5 + (typeof params['transform.positionX'] === 'number' ? params['transform.positionX'] : 0) / size.width;
        const y = 0.5 + (typeof params['transform.positionY'] === 'number' ? params['transform.positionY'] : 0) / size.height;
        clips.push({
          ...base,
          kind: track.name === 'Captions' ? 'caption' : 'text',
          text: String(element.params.content ?? ''),
          font: String(element.params.fontFamily ?? '').replace(/ Variable$/, ''),
          color: typeof element.params.color === 'string' ? element.params.color : undefined,
          bbox: [x - width / 2, y - height / 2, width, height],
        });
      } else if (element.type === 'audio') clips.push({ ...base, kind: 'audio' });
      else if (element.type === 'video' || element.type === 'image') {
        const transition = typeof element.params['transition.type'] === 'string' ? element.params['transition.type'] : undefined;
        clips.push({ ...base, kind: element.type, ...(transition && transition !== 'none' ? { transition } : {}) });
      }
    }
  const end = clips.reduce((max, clip) => Math.max(max, clip.start + clip.duration), 0);
  const usesAi = !!options.aiMedia && allTracks(project).some((track) => track.elements.some((element) => 'mediaId' in element && options.aiMedia!.has(element.mediaId)));
  return {
    platform: options.platform ?? null,
    aspect: ASPECT[project.shape],
    format_id: null,
    duration: Math.round(end * 100) / 100,
    ai_content: options.aiContent ?? usesAi,
    clips,
  };
}

/** A 404 means this build has no kits or image sources. */
async function routed<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (cause) {
    if (cause instanceof ApiError && cause.status === 404 && !cause.detail.includes(':')) throw new ToolError('unavailable', 'Channel Kits are not part of this build');
    if (cause instanceof ApiError) throw new ToolError('refused', cause.detail);
    throw cause;
  }
}

export const httpKits: KitProvider = {
  list: () => routed(async () => (await apiJson<{ kits: KitSummary[] }>('/kits')).kits),
  get: (id) => routed(() => apiJson<Kit>(`/kits/${encodeURIComponent(id)}`)),
  check: (id, descriptor) =>
    routed(() =>
      apiJson<{ ok: boolean; issues: KitIssue[] }>(`/kits/${encodeURIComponent(id)}/check`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(descriptor),
      }),
    ),
};

const POLL_MS = 1500;
const MAX_WAIT_MS = 10 * 60 * 1000;

export const httpImages: ImageSource = {
  preview: (request) =>
    routed(() =>
      apiJson<ImagePreview>('/images/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request),
      }),
    ),
  async generate(preview, request, signal) {
    const { job_id } = await routed(() =>
      apiJson<{ job_id: string }>('/images/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...request, source_id: preview.source_id, prompt: preview.prompt }),
      }),
    );
    const started = Date.now();
    while (Date.now() - started < MAX_WAIT_MS) {
      signal?.throwIfAborted();
      const job = await routed(() =>
        apiJson<{ status: string; error?: string | null; media?: EditorMedia | null }>(`/images/jobs/${encodeURIComponent(job_id)}`),
      );
      if (job.status === 'done' && job.media) return { ...job.media, kind: 'image', duration: null };
      if (job.status === 'failed' || job.status === 'cancelled') throw new ToolError('image_failed', job.error ?? job.status);
      await new Promise((resolve) => setTimeout(resolve, POLL_MS));
    }
    void apiJson(`/images/jobs/${encodeURIComponent(job_id)}/cancel`, { method: 'POST' }).catch(() => undefined);
    throw new ToolError('image_timeout');
  },
};

/** The kit as the agent should read it: brand rules only, trimmed. */
export function kitBrief(kit: Kit) {
  return {
    id: kit.id,
    name: kit.name,
    description: kit.description,
    palette: kit.identity?.palette,
    fonts: kit.identity?.fonts?.map((font) => ({ family: font.family, role: font.role })),
    motion: kit.motion,
    brand_voice_id: kit.audio?.brand_voice_id ?? null,
    characters: kit.characters?.map(({ id, name, personality, catchphrases, voice_id }) => ({ id, name, personality, catchphrases, voice_id })),
    voice_tone: kit.voice_tone,
    audience: kit.audience,
    products: kit.products,
    formats: kit.formats,
    captions: kit.captions,
    legal: kit.legal,
    recent_episodes: kit.memory?.slice(-10),
  };
}
