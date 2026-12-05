import { ApiError, apiJson } from '@/lib/api/client';

/** Mirrors backend/api/routers/images.py. */
export type ImageSourceId = 'codex' | 'agy' | 'comfyui' | 'openai';
export const IMAGE_SOURCE_IDS: readonly ImageSourceId[] = ['codex', 'agy', 'comfyui', 'openai'];

export interface ImageSourceState {
  id: ImageSourceId;
  available: boolean;
  detail: string;
  local: boolean;
  destination: string;
}
export interface ImageSources {
  active: 'off' | ImageSourceId;
  sources: ImageSourceState[];
  settings: {
    comfyui_url: string;
    comfyui_workflow: string;
    openai_base_url: string;
    openai_model: string;
    openai_key_set: boolean;
  };
}
export interface SourcesUpdate {
  active: 'off' | ImageSourceId;
  comfyui_url?: string;
  comfyui_workflow?: string;
  openai_base_url?: string;
  openai_model?: string;
  openai_key?: string;
}
export type ImageSize = 'square' | 'portrait' | 'landscape';
export interface ImageRequest {
  prompt: string;
  kit_id?: string | null;
  character_id?: string | null;
  reference_media_ids?: string[];
  use_character_references?: boolean;
  transparent?: boolean;
  size?: ImageSize;
}
export interface ImagePreview {
  source_id: ImageSourceId;
  destination: string;
  local: boolean;
  prompt: string;
  references: { key: string; name: string; url: string }[];
  estimate_seconds: number;
}
export interface ImageMedia {
  id: string;
  kind: 'image';
  name: string;
  width: number;
  height: number;
  url: string;
  provenance: { prompt: string; source: string; created_at: number; ai_generated: boolean };
}
export interface ImageJob {
  id: string;
  source: ImageSourceId;
  status: 'queued' | 'running' | 'done' | 'failed' | 'cancelled';
  progress: number;
  stage: string;
  error: string | null;
  media: ImageMedia | null;
}

export const getImageSources = () => apiJson<ImageSources>('/images/sources');
export const updateImageSources = (body: SourcesUpdate) =>
  apiJson<ImageSources>('/images/sources', { method: 'PUT', body: JSON.stringify(body) });
export const previewImage = (req: ImageRequest) =>
  apiJson<ImagePreview>('/images/preview', { method: 'POST', body: JSON.stringify(req) });
export const generateImage = (req: ImageRequest & { source_id: ImageSourceId }) =>
  apiJson<{ job_id: string }>('/images/generate', { method: 'POST', body: JSON.stringify(req) });
export const getImageJob = (id: string) => apiJson<ImageJob>(`/images/jobs/${id}`);
export const cancelImageJob = (id: string) =>
  apiJson<ImageJob>(`/images/jobs/${id}/cancel`, { method: 'POST' });
export const imageLibrary = () => apiJson<{ images: ImageMedia[] }>('/images/library');

/** Codes with their own sentence (`images:<code>` from the API or a job's `error`). */
const KNOWN = new Set([
  'off',
  'not_installed',
  'source_changed',
  'timeout',
  'cli_failed',
  'no_image',
  'bad_image',
  'comfyui_unreachable',
  'comfyui_workflow',
  'provider_failed',
  'no_key',
  'comfyui_url',
  'base_url',
  'unavailable',
]);

export function imageErrorKey(error: unknown): string {
  const raw =
    typeof error === 'string' ? error : error instanceof ApiError ? error.detail : '';
  const code = raw.startsWith('images:') ? raw.slice(7) : raw;
  return KNOWN.has(code) ? `imageSources.error_${code}` : 'imageSources.error_generic';
}

/** The placeholder a ComfyUI workflow marks the prompt with (shown literally in hints). */
export const PROMPT_TOKEN = '{{prompt}}';

export function imageErrorText(t: (key: string, options?: Record<string, unknown>) => string, error: unknown) {
  return t(imageErrorKey(error), { token: PROMPT_TOKEN });
}
