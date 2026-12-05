import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

// Each test re-imports the page after vi.resetModules; a cold import under a full
// parallel run can exceed the 5 s default.
vi.setConfig({ testTimeout: 30_000 });

const mock = vi.hoisted(() => ({
  status: {} as Record<string, unknown>,
  job: null as Record<string, unknown> | null,
  apiJson: vi.fn(),
  apiFetch: vi.fn(),
  stream: vi.fn(),
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) =>
      options && Object.keys(options).length ? `${key} ${JSON.stringify(options)}` : key,
  }),
}));
vi.mock('@/lib/api/client', () => {
  class ApiError extends Error {
    constructor(
      readonly status: number,
      readonly detail: string,
      readonly payload: unknown = null,
    ) {
      super(detail);
    }
  }
  return {
    ApiError,
    apiJson: mock.apiJson,
    apiFetch: mock.apiFetch,
    apiPath: (path: string) => '/api' + path,
    describeError: (error: unknown) => (error instanceof Error ? error.message : String(error)),
  };
});
vi.mock('@/lib/api/event-stream', () => ({ consumeTaskStream: mock.stream }));
vi.mock('@/lib/export-history', () => ({ saveExport: vi.fn() }));
vi.mock('@/components/bridge', () => ({ getBridge: () => null }));

async function renderPage() {
  vi.resetModules();
  const { VideoUpscale } = await import('./video-upscale');
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <VideoUpscale />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mock.status = {
    installed: true,
    supported: true,
    download_bytes: 45_474_481,
    source: 'github.com/xinntao/Real-ESRGAN',
    active_job: null,
  };
  mock.job = null;
  mock.apiJson.mockImplementation(async (path: string) => {
    if (path === '/video-upscale/status') return mock.status;
    if (path.endsWith('/cancel')) return { ...mock.job, state: 'cancelled', stage: 'cancelled' };
    return mock.job;
  });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it('asks before downloading the engine and names its size and origin', async () => {
  mock.status = { ...mock.status, installed: false };
  mock.stream.mockResolvedValue(undefined);
  await renderPage();
  expect(
    await screen.findByText(
      'video_upscale.install_consent {"size":45,"source":"github.com/xinntao/Real-ESRGAN"}',
    ),
  ).toBeTruthy();
  expect(mock.stream).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: /video_upscale.install$/ }));
  await waitFor(() =>
    expect(mock.stream.mock.calls[0]?.[0]).toBe('/video-upscale/install-stream'),
  );
});

it('explains a missing Vulkan GPU during install', async () => {
  mock.status = { ...mock.status, installed: false };
  mock.stream.mockImplementation(async (_path: string, onEvent: (e: unknown) => boolean) => {
    onEvent({ type: 'error', error: 'no_vulkan_gpu', reason: 'No Vulkan-capable GPU was found.' });
  });
  await renderPage();
  fireEvent.click(await screen.findByRole('button', { name: /video_upscale.install$/ }));
  expect(await screen.findByText('video_upscale.errors.no_vulkan_gpu')).toBeTruthy();
});

it('uploads the chosen video with the chosen model, then shows progress and can cancel', async () => {
  mock.job = {
    id: '0123456789abcdef',
    state: 'running',
    stage: 'upscale',
    progress: 0.42,
    error: null,
    message: null,
    detail: {},
    name: 'clip',
    output: {},
    result_ready: false,
  };
  mock.apiFetch.mockResolvedValue({ json: async () => mock.job });
  await renderPage();
  const start = await screen.findByRole('button', { name: /video_upscale.start/ });
  expect((start as HTMLButtonElement).disabled).toBe(true);
  const input = document.querySelector('input[type="file"]') as HTMLInputElement;
  fireEvent.change(input, {
    target: { files: [new File(['x'], 'clip.mp4', { type: 'video/mp4' })] },
  });
  fireEvent.click(screen.getByRole('button', { name: 'video_upscale.model_anime' }));
  fireEvent.click(start);
  await waitFor(() => expect(mock.apiFetch).toHaveBeenCalled());
  const [path, init] = mock.apiFetch.mock.calls[0];
  expect(path).toBe('/video-upscale/jobs');
  const body = init.body as FormData;
  expect((body.get('video') as File).name).toBe('clip.mp4');
  expect(body.get('model')).toBe('realesr-animevideov3');

  expect(await screen.findByText('video_upscale.stage.upscale · 42%')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: /video_upscale.cancel/ }));
  await waitFor(() =>
    expect(mock.apiJson).toHaveBeenCalledWith('/video-upscale/jobs/0123456789abcdef/cancel', {
      method: 'POST',
    }),
  );
  expect(await screen.findByText('video_upscale.cancelled')).toBeTruthy();
});

it('resumes the running job after leaving and coming back to the page', async () => {
  mock.status = { ...mock.status, active_job: 'fedcba9876543210' };
  mock.job = {
    id: 'fedcba9876543210',
    state: 'running',
    stage: 'extract',
    progress: 0.05,
    error: null,
    message: null,
    detail: {},
    name: 'clip',
    output: {},
    result_ready: false,
  };
  await renderPage();
  expect(await screen.findByText('video_upscale.stage.extract · 5%')).toBeTruthy();
});

it('shows the finished 1080p video with a save button', async () => {
  mock.status = { ...mock.status, active_job: 'fedcba9876543210' };
  mock.job = {
    id: 'fedcba9876543210',
    state: 'done',
    stage: 'done',
    progress: 1,
    error: null,
    message: null,
    detail: {},
    name: 'clip',
    output: { width: 1440, height: 1080 },
    result_ready: true,
  };
  await renderPage();
  expect(await screen.findByText('video_upscale.done {"width":1440,"height":1080}')).toBeTruthy();
  expect(document.querySelector('video')?.getAttribute('src')).toBe(
    '/api/video-upscale/jobs/fedcba9876543210/result',
  );
  expect(screen.getByRole('button', { name: /video_upscale.save/ })).toBeTruthy();
});

it('maps known error codes to their message and keeps unknown ones verbatim', async () => {
  const { upscaleErrorMessage } = await import('./video-upscale');
  const t = (key: string, options?: Record<string, unknown>) =>
    options && Object.keys(options).length ? `${key} ${JSON.stringify(options)}` : key;
  expect(upscaleErrorMessage(t, 'disk_full', 'x', { need_gb: 3, free_gb: 1 })).toBe(
    'video_upscale.errors.disk_full {"need_gb":3,"free_gb":1}',
  );
  expect(upscaleErrorMessage(t, 'something_new', 'Backend said so')).toBe('Backend said so');
  expect(upscaleErrorMessage(t, null, 'Plain')).toBe('Plain');
});
