import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  GPU_CACHE_CHANNELS,
  GPU_CACHE_DIRS,
  GPU_CACHE_STATE_FILE,
  checkGpuFingerprint,
  clearGpuCaches,
  gpuFingerprint,
  prepareGpuCacheBeforeReady,
  readGpuCacheState,
  registerGpuCacheIpc,
} from './gpu-cache';

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'gpu-cache-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function seedCaches(): void {
  for (const name of GPU_CACHE_DIRS) {
    mkdirSync(join(dir, name), { recursive: true });
    writeFileSync(join(dir, name, 'data_0'), 'stale pipeline');
  }
  // Something else in userData that must survive.
  writeFileSync(join(dir, 'Preferences'), '{}');
}

const cachesLeft = () => GPU_CACHE_DIRS.filter((name) => existsSync(join(dir, name)));
const record = (state: object) =>
  writeFileSync(join(dir, GPU_CACHE_STATE_FILE), JSON.stringify(state));

const NVIDIA = {
  gpuDevice: [
    {
      vendorId: 0x10de,
      deviceId: 0x2504,
      active: true,
      driverVendor: 'NVIDIA',
      driverVersion: '32.0.15.6094',
    },
    { vendorId: 0x1414, deviceId: 0x8c, active: false },
  ],
};

describe('gpuFingerprint', () => {
  it('names the active adapter and its driver', () => {
    expect(gpuFingerprint(NVIDIA)).toBe('0x10de 0x2504 NVIDIA 32.0.15.6094');
  });
  it('changes when only the driver changes', () => {
    const updated = { gpuDevice: [{ ...NVIDIA.gpuDevice[0], driverVersion: '32.0.15.7000' }] };
    expect(gpuFingerprint(updated)).not.toBe(gpuFingerprint(NVIDIA));
  });
  it('is null when nothing is reported', () => {
    expect(gpuFingerprint(null)).toBeNull();
    expect(gpuFingerprint({ gpuDevice: [] })).toBeNull();
  });
});

describe('clearGpuCaches', () => {
  it('removes only the GPU caches', () => {
    seedCaches();
    expect(clearGpuCaches(dir).sort()).toEqual([...GPU_CACHE_DIRS].sort());
    expect(cachesLeft()).toEqual([]);
    expect(existsSync(join(dir, 'Preferences'))).toBe(true);
  });
});

describe('prepareGpuCacheBeforeReady', () => {
  it('clears caches nobody recorded (installs from before this check)', () => {
    seedCaches();
    expect(prepareGpuCacheBeforeReady({ dir, electronVersion: '44.3.0' })).toBe('unrecorded');
    expect(cachesLeft()).toEqual([]);
    expect(readGpuCacheState(dir)).toEqual({ electron: '44.3.0', gpu: null, pendingClear: false });
  });

  it('leaves caches alone when nothing changed', () => {
    record({ electron: '44.3.0', gpu: gpuFingerprint(NVIDIA), pendingClear: false });
    seedCaches();
    expect(prepareGpuCacheBeforeReady({ dir, electronVersion: '44.3.0' })).toBeNull();
    expect(cachesLeft()).toEqual([...GPU_CACHE_DIRS]);
  });

  it('clears when Electron changed, keeping the GPU fingerprint', () => {
    record({ electron: '43.0.0', gpu: 'g', pendingClear: false });
    seedCaches();
    expect(prepareGpuCacheBeforeReady({ dir, electronVersion: '44.3.0' })).toBe('electron_changed');
    expect(cachesLeft()).toEqual([]);
    expect(readGpuCacheState(dir)?.gpu).toBe('g');
  });

  it('clears a requested clear once', () => {
    record({ electron: '44.3.0', gpu: 'g', pendingClear: true });
    seedCaches();
    expect(prepareGpuCacheBeforeReady({ dir, electronVersion: '44.3.0' })).toBe('requested');
    expect(cachesLeft()).toEqual([]);
    seedCaches();
    expect(prepareGpuCacheBeforeReady({ dir, electronVersion: '44.3.0' })).toBeNull();
    expect(cachesLeft()).toEqual([...GPU_CACHE_DIRS]);
  });
});

describe('checkGpuFingerprint', () => {
  const current = gpuFingerprint(NVIDIA);

  it('records the first fingerprint without restarting', () => {
    record({ electron: '44.3.0', gpu: null, pendingClear: false });
    expect(
      checkGpuFingerprint({
        dir,
        electronVersion: '44.3.0',
        gpu: current,
        clearedThisLaunch: false,
      }),
    ).toBe('ok');
    expect(readGpuCacheState(dir)?.gpu).toBe(current);
  });

  it('asks for a restart and a clear when the adapter or driver changed', () => {
    record({ electron: '44.3.0', gpu: '0x10de 0x2504 NVIDIA 31.0.0.0', pendingClear: false });
    expect(
      checkGpuFingerprint({
        dir,
        electronVersion: '44.3.0',
        gpu: current,
        clearedThisLaunch: false,
      }),
    ).toBe('relaunch');
    expect(readGpuCacheState(dir)).toEqual({
      electron: '44.3.0',
      gpu: current,
      pendingClear: true,
    });
    // The restart clears the caches before the GPU process opens them, and does not ask again.
    seedCaches();
    expect(prepareGpuCacheBeforeReady({ dir, electronVersion: '44.3.0' })).toBe('requested');
    expect(cachesLeft()).toEqual([]);
    expect(
      checkGpuFingerprint({
        dir,
        electronVersion: '44.3.0',
        gpu: current,
        clearedThisLaunch: true,
      }),
    ).toBe('ok');
  });

  it('never restarts twice in a row, even if the fingerprint keeps changing', () => {
    record({ electron: '44.3.0', gpu: 'a', pendingClear: false });
    expect(
      checkGpuFingerprint({ dir, electronVersion: '44.3.0', gpu: 'b', clearedThisLaunch: true }),
    ).toBe('ok');
    expect(readGpuCacheState(dir)).toEqual({ electron: '44.3.0', gpu: 'b', pendingClear: false });
  });

  it('keeps going when the GPU cannot be read', () => {
    record({ electron: '44.3.0', gpu: 'a', pendingClear: false });
    expect(
      checkGpuFingerprint({ dir, electronVersion: '44.3.0', gpu: null, clearedThisLaunch: false }),
    ).toBe('ok');
    expect(readGpuCacheState(dir)?.gpu).toBe('a');
  });
});

describe('registerGpuCacheIpc', () => {
  function register() {
    const handlers = new Map<string, (event: { sender: unknown }) => unknown>();
    const calls: string[] = [];
    registerGpuCacheIpc({
      ipcMain: { handle: (channel, listener) => handlers.set(channel, listener) },
      assertTrusted: (event) => {
        if (event.sender !== 'main-frame') throw new Error('untrusted');
      },
      dir: () => dir,
      electronVersion: '44.3.0',
      restart: async () => {
        calls.push('restart');
      },
    });
    return { handlers, calls };
  }

  it('a reported failure clears the caches at the next start', async () => {
    record({ electron: '44.3.0', gpu: 'g', pendingClear: false });
    const { handlers, calls } = register();
    await handlers.get(GPU_CACHE_CHANNELS.reportFailure)!({ sender: 'main-frame' });
    expect(readGpuCacheState(dir)?.pendingClear).toBe(true);
    expect(calls).toEqual([]);
  });

  it('reset marks the clear and restarts', async () => {
    record({ electron: '44.3.0', gpu: 'g', pendingClear: false });
    const { handlers, calls } = register();
    await handlers.get(GPU_CACHE_CHANNELS.resetAndRestart)!({ sender: 'main-frame' });
    expect(readGpuCacheState(dir)?.pendingClear).toBe(true);
    expect(calls).toEqual(['restart']);
  });

  it('refuses untrusted frames', async () => {
    record({ electron: '44.3.0', gpu: 'g', pendingClear: false });
    const { handlers, calls } = register();
    await expect(
      Promise.resolve().then(() =>
        handlers.get(GPU_CACHE_CHANNELS.resetAndRestart)!({ sender: 'iframe' }),
      ),
    ).rejects.toThrow('untrusted');
    expect(readGpuCacheState(dir)?.pendingClear).toBe(false);
    expect(calls).toEqual([]);
    expect(JSON.parse(readFileSync(join(dir, GPU_CACHE_STATE_FILE), 'utf8')).pendingClear).toBe(
      false,
    );
  });
});
