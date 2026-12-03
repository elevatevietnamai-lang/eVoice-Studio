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

const apiJson = vi.fn<(path: string, init?: RequestInit) => Promise<unknown>>();
vi.mock('@/lib/api/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api/client')>()),
  apiJson: (path: string, init?: RequestInit) => apiJson(path, init),
}));

const dub = vi.hoisted(() => ({
  session: {
    filename: 'harbour.mp4',
    duration: 42,
    segments: [] as unknown[],
  },
}));
vi.mock('../dub/dub-session', () => ({ useDubSession: () => dub.session }));

const navigate = vi.hoisted(() => vi.fn());
vi.mock('@/router', () => ({ router: { navigate } }));

import { ApiError } from '@/lib/api/client';
import { MusicAiPrompt, projectLines, promptLines, type AiPromptResult } from './music-ai-prompt';

const READY = { ready: true, reason: null, provider_id: 'ollama', display_name: 'Ollama', local: true };
const SEGMENTS = [
  { id: 'a', start: 0, end: 2.5, text: 'Morning at the harbour', speaker_id: 'S1', direction: 'calm' },
  { id: 'b', start: 3, end: 6, text: '', text_original: 'Boats head out', instruct: 'excited' },
  { id: 'c', start: 7, end: 7, text: 'zero length' },
];
const RESULT: AiPromptResult = {
  suggestion: {
    caption: 'cinematic ambient, hopeful, warm piano',
    lyrics: '',
    bpm: 84,
    key_scale: 'D minor',
    time_signature: '4',
    duration: 42,
    vocal_language: '',
    instrumental: true,
  },
  rationale: 'Calm talk that lifts at the end.',
  duration_clamped: false,
  analysis: { duration: 42, lines: 2, speakers: 1, words_per_minute: 120 },
};

function route(provider: unknown = READY) {
  apiJson.mockImplementation(async (path, init) => {
    if (path === '/music/prompt-writer' && !init) return provider;
    if (path === '/projects') return [];
    if (path === '/music/prompt-writer') return RESULT;
    throw new Error(`unexpected ${path}`);
  });
}

function mount(onApply = vi.fn()) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MusicAiPrompt
        disabled={false}
        instrumental
        describeKey={(value) => value}
        describeMeter={(value) => value}
        onApply={onApply}
      />
    </QueryClientProvider>,
  );
  return onApply;
}

const posts = () => apiJson.mock.calls.filter(([, init]) => init?.method === 'POST');

beforeEach(() => {
  apiJson.mockReset();
  navigate.mockReset();
  dub.session.segments = SEGMENTS;
});
afterEach(cleanup);

describe('transcript lines', () => {
  it('keeps timed lines with text, falling back to the original words and the instruct cue', () => {
    expect(promptLines(SEGMENTS)).toEqual([
      { start: 0, end: 2.5, text: 'Morning at the harbour', speaker_id: 'S1', direction: 'calm' },
      { start: 3, end: 6, text: 'Boats head out', speaker_id: '', direction: 'excited' },
    ]);
    expect(promptLines('nope')).toEqual([]);
  });

  it('reads saved projects from dubSegments, then legacy segments', () => {
    const base = { id: 'p', name: 'P' };
    expect(projectLines({ ...base, state: { dubSegments: SEGMENTS, segments: [] } })).toHaveLength(2);
    expect(projectLines({ ...base, state: { segments: SEGMENTS } })).toHaveLength(2);
    // An explicit empty list wins over an older snapshot.
    expect(projectLines({ ...base, state: { dubSegments: [], segments: SEGMENTS } })).toEqual([]);
  });
});

describe('MusicAiPrompt', () => {
  it('has a ? hint that explains what it reads and where it sends it', async () => {
    route();
    mount();
    const hint = screen.getByRole('button', {
      name: 'common.help_for:{"name":"musicStudio.ai_prompt"}',
    });
    fireEvent.click(hint);
    expect(await screen.findByText('musicStudio.ai_prompt_help')).toBeTruthy();
    expect(apiJson).not.toHaveBeenCalled();
  });

  it('sends nothing on open: it names the provider and what goes, then waits for Write', async () => {
    route();
    mount();
    expect(apiJson).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('musicStudio.ai_prompt'));
    const line = await screen.findByTestId('ai-prompt-destination');
    expect(line.textContent).toContain('musicStudio.ai_prompt_sends_local:{"provider":"Ollama"}');
    expect(line.textContent).toContain('musicStudio.ai_prompt_what_is_sent');
    expect((await screen.findByTestId('ai-prompt-summary')).textContent).toBe(
      'musicStudio.ai_prompt_summary:{"lines":2,"length":"0:42"}',
    );
    expect(posts()).toEqual([]);
  });

  it('guides to LLM settings when no provider is set up and never offers Write', async () => {
    route({ ready: false, reason: 'no_provider', provider_id: null, display_name: null, local: null });
    mount();
    fireEvent.click(screen.getByText('musicStudio.ai_prompt'));
    expect(await screen.findByText('musicStudio.ai_prompt_not_ready_no_provider:{"provider":""}')).toBeTruthy();
    expect(screen.queryByText('musicStudio.ai_prompt_write')).toBeNull();
    fireEvent.click(screen.getByText('musicStudio.ai_prompt_open_settings'));
    await waitFor(() =>
      expect(navigate).toHaveBeenCalledWith({ to: '/settings/models/$family', params: { family: 'llm' } }),
    );
    expect(posts()).toEqual([]);
  });

  it('writes with the shown provider, then applies the edited draft', async () => {
    route();
    const onApply = mount();
    fireEvent.click(screen.getByText('musicStudio.ai_prompt'));
    await screen.findByTestId('ai-prompt-summary');
    fireEvent.click(screen.getByText('musicStudio.ai_prompt_write'));
    const caption = await screen.findByDisplayValue(RESULT.suggestion.caption);
    const [[path, init]] = posts();
    expect(path).toBe('/music/prompt-writer');
    const body = JSON.parse(String(init?.body));
    expect(body).toMatchObject({ provider_id: 'ollama', instrumental: true, language: 'vi', duration: 42 });
    expect(body.title).toBe('harbour.mp4');
    expect(body.segments).toHaveLength(2);
    expect(screen.getByText(RESULT.rationale)).toBeTruthy();

    fireEvent.change(caption, { target: { value: 'lofi, mellow, rhodes' } });
    fireEvent.change(screen.getByDisplayValue('84'), { target: { value: '9x0' } });
    fireEvent.click(screen.getByText('musicStudio.ai_prompt_apply'));
    expect(onApply).toHaveBeenCalledWith({
      prompt: 'lofi, mellow, rhodes',
      lyrics: '',
      instrumental: true,
      bpm: '90',
      keyScale: 'D minor',
      timeSignature: '4',
      duration: 42,
      vocalLanguage: '',
    });
  });

  it('shows a refusal as its own sentence', async () => {
    route();
    apiJson.mockImplementation(async (path, init) => {
      if (path === '/projects') return [];
      if (!init) return READY;
      throw new ApiError(502, 'prompt_writer:provider_failed');
    });
    mount();
    fireEvent.click(screen.getByText('musicStudio.ai_prompt'));
    await screen.findByTestId('ai-prompt-summary');
    fireEvent.click(screen.getByText('musicStudio.ai_prompt_write'));
    expect(await screen.findByText('musicStudio.ai_prompt_error_provider_failed')).toBeTruthy();
  });

  it('explains that a transcript is needed when there is no dub', async () => {
    dub.session.segments = [];
    route();
    mount();
    fireEvent.click(screen.getByText('musicStudio.ai_prompt'));
    expect(await screen.findByText('musicStudio.ai_prompt_no_source')).toBeTruthy();
    expect(screen.getByText('musicStudio.ai_prompt_write').closest('button')?.disabled).toBe(true);
  });
});
