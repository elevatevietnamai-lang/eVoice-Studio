import { ApiError, apiFetch, apiJson } from '@/lib/api/client';

/** Mirrors backend/services/channel_kit.py (schema_version 1). */
export interface Logo {
  id: string;
  variant: 'primary' | 'light' | 'dark' | 'icon' | 'mono' | 'wordmark';
  asset: string | null;
  clear_space: number;
  min_width: number;
  note: string;
}
export interface Swatch {
  name: string;
  hex: string;
  role: 'primary' | 'secondary' | 'accent' | 'background' | 'text' | 'other';
  usage: number;
}
export interface Font {
  family: string;
  role: 'heading' | 'body' | 'caption' | 'other';
  asset: string | null;
  weights: number[];
}
export interface NamedAsset {
  name: string;
  asset: string | null;
}
export interface Character {
  id: string;
  name: string;
  personality: string;
  catchphrases: string[];
  voice_id: string;
  appearance: string;
  references: { pose: string; asset: string | null }[];
  animation: { kind: 'lottie' | 'rive' | ''; asset: string | null };
}
export interface Persona {
  name: string;
  description: string;
  pains: string[];
  benefits: string[];
}
export interface Product {
  id: string;
  name: string;
  price: string;
  usps: string[];
  proofs: string[];
  images: string[];
}
export interface ChannelFormat {
  id: string;
  name: string;
  series: string;
  platform: 'tiktok' | 'reels' | 'shorts' | 'youtube' | 'facebook' | 'other';
  aspect: '9:16' | '1:1' | '16:9' | '4:5' | '4:3';
  duration_min: number;
  duration_max: number;
  structure: { name: string; seconds: number }[];
  safe_zone: { top: number; bottom: number; left: number; right: number } | null;
}
export interface Episode {
  date: string;
  title: string;
  topic: string;
  hook: string;
  cta: string;
}
export interface KitBody {
  name: string;
  description: string;
  identity: {
    logos: Logo[];
    palette: Swatch[];
    fonts: Font[];
    corner_radius: number;
    image_style: string;
    allow_neutrals: boolean;
  };
  motion: {
    easing: string[];
    speed: 'slow' | 'medium' | 'fast' | '';
    transitions_allowed: string[];
    text_in: string;
    text_out: string;
    intro_asset: string | null;
    outro_asset: string | null;
    lower_third_asset: string | null;
    note: string;
  };
  audio: {
    brand_voice_id: string;
    speech_rate: number;
    emotion: string;
    music: NamedAsset[];
    jingle: string | null;
    logo_sound: string | null;
    sfx: NamedAsset[];
  };
  characters: Character[];
  voice_tone: {
    tone: string;
    address: string;
    preferred_words: string[];
    banned_words: string[];
    ctas: string[];
    hashtags: string[];
    sign_off: string;
  };
  audience: Persona[];
  products: Product[];
  formats: ChannelFormat[];
  captions: {
    font: string;
    color: string;
    highlight_color: string;
    position: 'bottom' | 'middle' | 'top' | '';
    karaoke: boolean;
    bilingual: boolean;
  };
  legal: { disclaimer: string; watermark_asset: string | null; ai_label: boolean; ai_label_text: string };
  references: { name: string; asset: string | null; notes: string }[];
  memory: Episode[];
}
export type AssetKind = 'image' | 'font' | 'audio' | 'video' | 'lottie' | 'rive';
export interface AssetInfo {
  kind: AssetKind;
  name: string;
  ext: string;
  size: number;
  mime: string;
  url: string;
}
export interface Kit extends KitBody {
  id: string;
  format: 'evkit';
  schema_version: number;
  created_at: number;
  updated_at: number;
  assets: Record<string, AssetInfo>;
}
export interface KitSummary {
  id: string;
  name: string;
  description: string;
  updated_at: number;
  logo_url: string | null;
}

export const ASSET_ACCEPT: Record<AssetKind, string> = {
  image: '.png,.jpg,.jpeg,.webp',
  font: '.ttf,.otf,.woff,.woff2',
  audio: '.mp3,.wav,.ogg,.m4a,.flac',
  video: '.mp4,.webm,.mov',
  lottie: '.json,.lottie',
  rive: '.riv',
};

export function emptyKit(name: string): KitBody {
  return {
    name,
    description: '',
    identity: { logos: [], palette: [], fonts: [], corner_radius: 0, image_style: '', allow_neutrals: true },
    motion: {
      easing: [],
      speed: '',
      transitions_allowed: [],
      text_in: '',
      text_out: '',
      intro_asset: null,
      outro_asset: null,
      lower_third_asset: null,
      note: '',
    },
    audio: { brand_voice_id: '', speech_rate: 1, emotion: '', music: [], jingle: null, logo_sound: null, sfx: [] },
    characters: [],
    voice_tone: {
      tone: '',
      address: '',
      preferred_words: [],
      banned_words: [],
      ctas: [],
      hashtags: [],
      sign_off: '',
    },
    audience: [],
    products: [],
    formats: [],
    captions: { font: '', color: '', highlight_color: '', position: '', karaoke: false, bilingual: false },
    legal: { disclaimer: '', watermark_asset: null, ai_label: false, ai_label_text: '' },
    references: [],
    memory: [],
  };
}

/** The writable part of a Kit (what PUT /kits/{id} takes). */
export function bodyOf(kit: Kit | KitBody): KitBody {
  const body = emptyKit(kit.name);
  for (const key of Object.keys(body) as (keyof KitBody)[])
    (body as unknown as Record<string, unknown>)[key] = structuredClone(kit[key]);
  return body;
}

export const newItemId = () => Math.random().toString(36).slice(2, 10);

/** `kits:<code>` from the API, or '' for anything else. */
export function kitErrorCode(error: unknown): string {
  const detail = error instanceof ApiError ? error.detail : '';
  return detail.startsWith('kits:') ? detail.slice(5) : '';
}

export const listKits = () => apiJson<{ kits: KitSummary[] }>('/kits');
export const getKit = (id: string) => apiJson<Kit>(`/kits/${id}`);
export const createKit = (body: KitBody) =>
  apiJson<Kit>('/kits', { method: 'POST', body: JSON.stringify(body) });
export const saveKit = (id: string, body: KitBody) =>
  apiJson<Kit>(`/kits/${id}`, { method: 'PUT', body: JSON.stringify(body) });
export const deleteKit = (id: string) => apiJson(`/kits/${id}`, { method: 'DELETE' });

export async function uploadAsset(kitId: string, file: File) {
  const form = new FormData();
  form.append('file', file);
  return apiJson<AssetInfo & { id: string }>(`/kits/${kitId}/assets`, { method: 'POST', body: form });
}

export async function importKit(file: File) {
  const form = new FormData();
  form.append('file', file);
  return apiJson<Kit>('/kits/import', { method: 'POST', body: form });
}

export async function exportKit(id: string): Promise<Blob> {
  const res = await apiFetch(`/kits/${id}/export`);
  return res.blob();
}

export interface GuidelineProvider {
  ready: boolean;
  reason: 'disabled' | 'no_provider' | 'unconfigured' | null;
  provider_id: string | null;
  display_name: string | null;
  local: boolean | null;
}
export const guidelineProvider = () => apiJson<GuidelineProvider>('/kits/guideline');

export async function draftFromGuideline(file: File, providerId: string, language: string) {
  const form = new FormData();
  form.append('file', file);
  form.append('provider_id', providerId);
  form.append('language', language);
  return apiJson<{ draft: Partial<KitBody>; sent_to: string | null }>('/kits/guideline', {
    method: 'POST',
    body: form,
  });
}

export const isImageGuideline = (name: string) => /\.(png|jpe?g|webp)$/i.test(name);
