/**
 * An export never writes empty frames: with a compositor that does not draw
 * it refuses up front, and a GPU that breaks mid-export cancels it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  GPU_UNAVAILABLE,
  compositorHealth,
  markCompositorBroken,
  resetCompositorHealthForTests,
} from '@/lib/opencut/compositor-health';
import { emptyProject } from './project';
import { addText } from './timeline-ops';

const gpu = vi.hoisted(() => ({ draws: true }));
const exporter = vi.hoisted(() => ({
  constructed: 0,
  cancelled: false,
  framesWritten: 0,
  duringExport: (() => undefined) as () => void,
}));

vi.mock('@/lib/opencut/vendor/services/renderer/gpu-renderer', () => ({
  initializeGpuRenderer: async () => undefined,
}));

vi.mock('@/lib/opencut/compositor-health', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/opencut/compositor-health')>();
  return {
    ...actual,
    // The readback check: draws while `gpu.draws`, and never once broken.
    probeCompositor: () => {
      if (actual.compositorHealth().state === 'broken') return false;
      if (!gpu.draws) {
        actual.markCompositorBroken('readback check drew rgba(0,0,0,0)');
        return false;
      }
      actual.markCompositorOk();
      return true;
    },
  };
});

vi.mock('@/lib/opencut/vendor/services/renderer/scene-exporter', () => ({
  SceneExporter: class {
    private cancelled = false;
    constructor() {
      exporter.constructed++;
    }
    on() {
      return this;
    }
    cancel() {
      this.cancelled = true;
      exporter.cancelled = true;
    }
    async export() {
      // Like OpenCut's exporter: the cancel flag is read before every frame.
      for (let frame = 0; frame < 10; frame++) {
        if (this.cancelled) return null;
        if (frame === 3) exporter.duringExport();
        exporter.framesWritten++;
      }
      return new ArrayBuffer(8);
    }
  },
}));

const { exportProject } = await import('./engine');

function projectWithText() {
  return addText(emptyProject(), 0, 'Hello').project;
}

beforeEach(() => {
  resetCompositorHealthForTests();
  gpu.draws = true;
  Object.assign(exporter, {
    constructed: 0,
    cancelled: false,
    framesWritten: 0,
    duringExport: () => undefined,
  });
  Object.defineProperty(document, 'fonts', { configurable: true, value: { load: async () => [] } });
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('exportProject and the GPU compositor', () => {
  it('exports when the compositor draws', async () => {
    const result = await exportProject(
      projectWithText(),
      () => undefined,
      new AbortController().signal,
    );
    expect(result?.blob.size).toBe(8);
    expect(exporter.framesWritten).toBe(10);
  });

  it('refuses before encoding anything when the compositor draws nothing', async () => {
    gpu.draws = false;
    await expect(
      exportProject(projectWithText(), () => undefined, new AbortController().signal),
    ).rejects.toThrow(GPU_UNAVAILABLE);
    expect(exporter.constructed).toBe(0);
    expect(exporter.framesWritten).toBe(0);
  });

  it('cancels at the next frame when the GPU breaks mid-export, and returns no file', async () => {
    exporter.duringExport = () => markCompositorBroken('device lost: Device removed');
    await expect(
      exportProject(projectWithText(), () => undefined, new AbortController().signal),
    ).rejects.toThrow(GPU_UNAVAILABLE);
    expect(exporter.cancelled).toBe(true);
    expect(exporter.framesWritten).toBe(4);
    expect(compositorHealth().state).toBe('broken');
  });

  it('refuses a finished export when the compositor stopped drawing by the end', async () => {
    exporter.duringExport = () => {
      gpu.draws = false;
    };
    await expect(
      exportProject(projectWithText(), () => undefined, new AbortController().signal),
    ).rejects.toThrow(GPU_UNAVAILABLE);
  });
});
