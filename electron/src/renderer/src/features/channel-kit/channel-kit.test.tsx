import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, values?: Record<string, unknown>) =>
      values ? `${key}:${JSON.stringify(values)}` : key,
    i18n: { language: 'vi', resolvedLanguage: 'vi' },
  }),
}));

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children }: { children: React.ReactNode }) => <a href="#settings">{children}</a>,
}));

const apiJson = vi.fn<(path: string, init?: RequestInit) => Promise<unknown>>();
vi.mock('@/lib/api/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api/client')>()),
  apiJson: (path: string, init?: RequestInit) => apiJson(path, init),
}));

import { ApiError } from '@/lib/api/client';
import { applyDraft } from './guideline-import';
import { ImageGenerator } from './image-generator';
import { imageErrorKey } from './image-api';
import { emptyKit, type Kit } from './kit-api';

const KIT: Kit = {
  ...emptyKit('Brand'),
  id: 'abcdefabcdef',
  format: 'evkit',
  schema_version: 1,
  created_at: 0,
  updated_at: 0,
  assets: {},
};

const SOURCES = (active: string) => ({
  active,
  sources: [],
  settings: {
    comfyui_url: '',
    comfyui_workflow: '',
    openai_base_url: '',
    openai_model: '',
    openai_key_set: false,
  },
});

function renderWithQuery(node: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{node}</QueryClientProvider>);
}

beforeEach(() => {
  apiJson.mockReset();
});
afterEach(cleanup);

describe('applyDraft', () => {
  it('merges only the chosen sections and never blanks typed values', () => {
    const kit = emptyKit('Mine');
    kit.voice_tone.tone = 'friendly';
    kit.identity.palette = [{ name: 'Old', hex: '#000000', role: 'text', usage: 0 }];
    const next = applyDraft(
      kit,
      {
        name: 'Guideline name',
        identity: { ...emptyKit('x').identity, palette: [{ name: 'Red', hex: '#ff0000', role: 'primary', usage: 0 }] },
        voice_tone: { ...emptyKit('x').voice_tone, tone: '', ctas: ['Shop now'] },
        legal: { ...emptyKit('x').legal, disclaimer: 'T&C' },
      },
      new Set(['identity', 'voice_tone'] as const),
    );
    expect(next.name).toBe('Mine'); // basics not chosen
    expect(next.identity.palette.map((s) => s.hex)).toEqual(['#000000', '#ff0000']);
    expect(next.voice_tone.tone).toBe('friendly');
    expect(next.voice_tone.ctas).toEqual(['Shop now']);
    expect(next.legal.disclaimer).toBe(''); // legal not chosen
    expect(kit.identity.palette).toHaveLength(1); // the input is not mutated
  });
});

describe('imageErrorKey', () => {
  it('maps API and job codes to their own sentence', () => {
    expect(imageErrorKey(new ApiError(409, 'images:source_changed'))).toBe('imageSources.error_source_changed');
    expect(imageErrorKey('timeout')).toBe('imageSources.error_timeout');
    expect(imageErrorKey(new Error('x'))).toBe('imageSources.error_generic');
  });
});

describe('ImageGenerator', () => {
  it('shows what will be sent, then sends exactly that prompt to that source', async () => {
    const preview = {
      source_id: 'codex',
      destination: 'OpenAI',
      local: false,
      prompt: 'a fox\n\nVisual style: flat',
      references: [],
      estimate_seconds: 120,
    };
    apiJson.mockImplementation(async (path, init) => {
      if (path === '/images/sources') return SOURCES('codex');
      if (path === '/images/preview') return preview;
      if (path === '/images/generate') return { job_id: 'job1' };
      if (path === '/images/jobs/job1')
        return { id: 'job1', source: 'codex', status: 'running', progress: 0.2, stage: 'running', error: null, media: null };
      throw new Error(`unexpected ${path} ${init?.method}`);
    });
    renderWithQuery(<ImageGenerator kit={KIT} />);
    const box = await screen.findByLabelText('imageSources.prompt');
    fireEvent.change(box, { target: { value: 'a fox' } });
    fireEvent.click(screen.getByText('imageSources.preview'));
    await screen.findByText(
      'imageSources.sends_remote:{"source":"imageSources.source_codex","destination":"OpenAI"}',
    );
    expect(screen.getByText(/Visual style: flat/)).toBeTruthy();
    expect(apiJson.mock.calls.some(([path]) => path === '/images/generate')).toBe(false);
    fireEvent.click(screen.getByText('imageSources.generate'));
    await waitFor(() => expect(apiJson.mock.calls.some(([path]) => path === '/images/generate')).toBe(true));
    const call = apiJson.mock.calls.find(([path]) => path === '/images/generate')!;
    const body = JSON.parse(String(call[1]?.body));
    expect(body.source_id).toBe('codex');
    expect(body.prompt).toBe(preview.prompt);
    expect(body.kit_id).toBe(KIT.id);
    await screen.findByText('imageSources.stage_running');
  });

  it('points to Settings when image sources are off and sends nothing', async () => {
    apiJson.mockResolvedValue(SOURCES('off'));
    renderWithQuery(<ImageGenerator kit={KIT} />);
    await screen.findByText('imageSources.off_hint');
    expect(screen.queryByLabelText('imageSources.prompt')).toBeNull();
    expect(apiJson.mock.calls.every(([path]) => path === '/images/sources')).toBe(true);
  });
});
