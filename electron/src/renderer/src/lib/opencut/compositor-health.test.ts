import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  PROBE_COLOR,
  compositorHealth,
  instrumentGlue,
  onCompositorHealth,
  probeCompositor,
  resetCompositorHealthForTests,
  watchGpuDevice,
  type ProbeCompositor,
} from './compositor-health';

// jsdom has no OffscreenCanvas; the probe only needs a 2D context to fill.
class FakeOffscreenCanvas {
  constructor(
    public width: number,
    public height: number,
  ) {}
  getContext() {
    return { fillStyle: '', fillRect: () => undefined };
  }
}

beforeEach(() => {
  resetCompositorHealthForTests();
  vi.stubGlobal('OffscreenCanvas', FakeOffscreenCanvas);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function fakeCompositor(
  overrides: Partial<ProbeCompositor> = {},
): ProbeCompositor & { released: string[] } {
  const released: string[] = [];
  return {
    released,
    ensureInitialized: () => undefined,
    upload: () => undefined,
    release: (id) => released.push(id),
    render: () => undefined,
    canvas: () => ({}) as CanvasImageSource,
    ...overrides,
  };
}

describe('probeCompositor', () => {
  it('passes when the test colour comes back', () => {
    const compositor = fakeCompositor();
    expect(
      probeCompositor(compositor, () => [...PROBE_COLOR, 255] as [number, number, number, number]),
    ).toBe(true);
    expect(compositorHealth()).toEqual({ state: 'ok' });
    expect(compositor.released).toHaveLength(1);
  });

  it('marks the compositor broken when it draws nothing (stale GPU cache: black preview, green export)', () => {
    expect(probeCompositor(fakeCompositor(), () => [0, 0, 0, 0])).toBe(false);
    expect(compositorHealth().state).toBe('broken');
  });

  it('draws a layer, not just a clear: a clear needs no pipeline', () => {
    const frames: unknown[] = [];
    probeCompositor(
      fakeCompositor({ render: (frame) => frames.push(frame) }),
      () => [...PROBE_COLOR, 255] as [number, number, number, number],
    );
    expect(frames).toHaveLength(1);
    expect((frames[0] as { items: { type: string }[] }).items.map((item) => item.type)).toEqual([
      'layer',
    ]);
  });

  it('marks the compositor broken when rendering throws, and still releases the probe texture', () => {
    const compositor = fakeCompositor({
      render: () => {
        throw new Error('Device removed');
      },
    });
    expect(probeCompositor(compositor, () => [255, 0, 255, 255])).toBe(false);
    expect(compositorHealth()).toMatchObject({
      state: 'broken',
      reason: expect.stringContaining('Device removed'),
    });
    expect(compositor.released).toHaveLength(1);
  });

  it('a broken compositor stays broken', () => {
    probeCompositor(fakeCompositor(), () => [0, 0, 0, 0]);
    expect(probeCompositor(fakeCompositor(), () => [255, 0, 255, 255])).toBe(false);
    expect(compositorHealth().state).toBe('broken');
  });
});

describe('watchGpuDevice', () => {
  function fakeDevice() {
    let lose: (info: { reason: string; message: string }) => void = () => undefined;
    const listeners: ((event: { error?: { message?: string } }) => void)[] = [];
    return {
      device: {
        lost: new Promise<{ reason: string; message: string }>((resolve) => (lose = resolve)),
        addEventListener: (
          _type: string,
          listener: (event: { error?: { message?: string } }) => void,
        ) => listeners.push(listener),
      },
      lose: (info: { reason: string; message: string }) => lose(info),
      error: (message: string) => listeners.forEach((listener) => listener({ error: { message } })),
    };
  }

  it('a lost device breaks the compositor and tells listeners', async () => {
    const seen: string[] = [];
    onCompositorHealth((health) => seen.push(health.state));
    const gpu = fakeDevice();
    watchGpuDevice(gpu.device);
    gpu.lose({ reason: 'unknown', message: 'Device removed' });
    await Promise.resolve();
    await Promise.resolve();
    expect(compositorHealth()).toMatchObject({
      state: 'broken',
      reason: expect.stringContaining('Device removed'),
    });
    expect(seen).toEqual(['broken']);
  });

  it('a device destroyed on purpose is not a failure', async () => {
    const gpu = fakeDevice();
    watchGpuDevice(gpu.device);
    gpu.lose({ reason: 'destroyed', message: '' });
    await Promise.resolve();
    await Promise.resolve();
    expect(compositorHealth().state).toBe('unknown');
  });

  it('an uncaptured error (pipeline creation failed) breaks the compositor', () => {
    const gpu = fakeDevice();
    watchGpuDevice(gpu.device);
    gpu.error('D3D12 create graphics pipeline state failed with D3D12_ERROR_ADAPTER_NOT_FOUND');
    expect(compositorHealth()).toMatchObject({
      state: 'broken',
      reason: expect.stringContaining('ADAPTER_NOT_FOUND'),
    });
  });
});

describe('instrumentGlue', () => {
  it('watches every device the wasm requests, whatever the import hash', async () => {
    let lose: (info: { reason: string }) => void = () => undefined;
    const device = { lost: new Promise<{ reason: string }>((resolve) => (lose = resolve)) };
    const requestDevice = vi.fn(() => Promise.resolve(device));
    const glue = instrumentGlue({ __wbg_requestDevice_0123abcd: requestDevice, other: 1 });
    expect(glue.other).toBe(1);
    await (glue.__wbg_requestDevice_0123abcd as (adapter: unknown) => Promise<unknown>)('adapter');
    expect(requestDevice).toHaveBeenCalledWith('adapter');
    lose({ reason: 'unknown' });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(compositorHealth().state).toBe('broken');
  });

  it('the opencut-wasm glue this app ships still has the import it wraps', async () => {
    // @ts-expect-error The glue module ships without its own type declarations.
    const glue = (await import('opencut-wasm/opencut_wasm_bg.js')) as Record<string, unknown>;
    expect(Object.keys(glue).some((name) => name.startsWith('__wbg_requestDevice_'))).toBe(true);
  });
});
