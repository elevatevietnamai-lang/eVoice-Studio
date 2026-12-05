/**
 * Chromium keeps compiled GPU pipelines on disk (Dawn's WebGPU and Graphite
 * caches, plus the GL shader cache). A cache written for another driver,
 * adapter or Chromium build can make every WebGPU pipeline fail to create,
 * which leaves the video editor's compositor drawing nothing at all.
 *
 * The caches are removed only before `app.whenReady()`: once the GPU process
 * runs it holds them open (locked on Windows). After ready the GPU fingerprint
 * is compared with the one recorded; a change marks the caches for removal
 * and restarts the app once, so the next start clears them before they open.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

export const GPU_CACHE_DIRS = ['DawnWebGPUCache', 'DawnGraphiteCache', 'GPUCache'] as const;
export const GPU_CACHE_STATE_FILE = 'gpu-cache-state.json';

export interface GpuCacheState {
  /** Electron version the caches were written by. */
  electron: string;
  /** Active adapter and driver the caches were written for; null until known. */
  gpu: string | null;
  /** Remove the caches on the next start, before the GPU process opens them. */
  pendingClear: boolean;
}

export interface GpuCacheFs {
  existsSync(path: string): boolean;
  readFileSync(path: string, encoding: 'utf8'): string;
  writeFileSync(path: string, data: string): void;
  mkdirSync(path: string, options: { recursive: true }): unknown;
  rmSync(path: string, options: { recursive: true; force: true }): void;
}

const nodeFs: GpuCacheFs = { existsSync, readFileSync, writeFileSync, mkdirSync, rmSync };

interface GpuDevice {
  vendorId?: number;
  deviceId?: number;
  active?: boolean;
  driverVendor?: string;
  driverVersion?: string;
}

/** The active adapter and its driver from `app.getGPUInfo('basic')`, or null when none is reported. */
export function gpuFingerprint(info: unknown): string | null {
  const devices = ((info as { gpuDevice?: GpuDevice[] } | null)?.gpuDevice ?? []).filter(Boolean);
  const active = devices.find((device) => device.active) ?? devices[0];
  if (!active) return null;
  const hex = (value: number | undefined) => `0x${(value ?? 0).toString(16)}`;
  return [
    hex(active.vendorId),
    hex(active.deviceId),
    active.driverVendor ?? '',
    active.driverVersion ?? '',
  ].join(' ');
}

function statePath(dir: string): string {
  return join(dir, GPU_CACHE_STATE_FILE);
}

export function readGpuCacheState(dir: string, fs: GpuCacheFs = nodeFs): GpuCacheState | null {
  try {
    const raw = JSON.parse(fs.readFileSync(statePath(dir), 'utf8')) as Partial<GpuCacheState>;
    if (typeof raw.electron !== 'string') return null;
    return {
      electron: raw.electron,
      gpu: typeof raw.gpu === 'string' ? raw.gpu : null,
      pendingClear: raw.pendingClear === true,
    };
  } catch {
    return null;
  }
}

function writeGpuCacheState(dir: string, state: GpuCacheState, fs: GpuCacheFs): void {
  try {
    fs.mkdirSync(dirname(statePath(dir)), { recursive: true });
    fs.writeFileSync(statePath(dir), `${JSON.stringify(state, null, 2)}\n`);
  } catch (error) {
    console.warn('[gpu-cache] could not record the GPU cache state', error);
  }
}

/** Removes the GPU caches under `dir`; returns the ones that were there. */
export function clearGpuCaches(dir: string, fs: GpuCacheFs = nodeFs): string[] {
  const removed: string[] = [];
  for (const name of GPU_CACHE_DIRS) {
    const path = join(dir, name);
    if (!fs.existsSync(path)) continue;
    try {
      fs.rmSync(path, { recursive: true, force: true });
      removed.push(name);
    } catch (error) {
      console.warn(`[gpu-cache] could not remove ${path}`, error);
    }
  }
  return removed;
}

export type GpuCacheClearReason = 'unrecorded' | 'requested' | 'electron_changed';

/**
 * Runs before `app.whenReady()`. Clears the caches when nothing was recorded
 * (they predate this check), when a clear was requested, or when Electron
 * changed. Returns why it cleared, or null.
 */
export function prepareGpuCacheBeforeReady({
  dir,
  electronVersion,
  fs = nodeFs,
}: {
  dir: string;
  electronVersion: string;
  fs?: GpuCacheFs;
}): GpuCacheClearReason | null {
  const state = readGpuCacheState(dir, fs);
  const reason: GpuCacheClearReason | null = !state
    ? 'unrecorded'
    : state.pendingClear
      ? 'requested'
      : state.electron !== electronVersion
        ? 'electron_changed'
        : null;
  if (!reason) return null;
  const removed = clearGpuCaches(dir, fs);
  if (removed.length) console.log(`[gpu-cache] cleared ${removed.join(', ')} (${reason})`);
  writeGpuCacheState(
    dir,
    { electron: electronVersion, gpu: state?.gpu ?? null, pendingClear: false },
    fs,
  );
  return reason;
}

/**
 * Runs after ready with the current GPU fingerprint. Returns 'relaunch' when
 * the caches were written for another adapter or driver: they are marked for
 * removal and the app should restart. A start that already cleared never
 * asks again, so an unstable fingerprint cannot loop.
 */
export function checkGpuFingerprint({
  dir,
  electronVersion,
  gpu,
  clearedThisLaunch,
  fs = nodeFs,
}: {
  dir: string;
  electronVersion: string;
  gpu: string | null;
  clearedThisLaunch: boolean;
  fs?: GpuCacheFs;
}): 'ok' | 'relaunch' {
  const state = readGpuCacheState(dir, fs);
  const changed = !!gpu && !!state?.gpu && state.gpu !== gpu;
  if (changed && !clearedThisLaunch) {
    writeGpuCacheState(dir, { electron: electronVersion, gpu, pendingClear: true }, fs);
    return 'relaunch';
  }
  writeGpuCacheState(
    dir,
    {
      electron: electronVersion,
      gpu: gpu ?? state?.gpu ?? null,
      pendingClear: state?.pendingClear ?? false,
    },
    fs,
  );
  return 'ok';
}

/** Marks the caches for removal at the next start (the renderer found the GPU broken, or the user asked). */
export function requestGpuCacheClear({
  dir,
  electronVersion,
  fs = nodeFs,
}: {
  dir: string;
  electronVersion: string;
  fs?: GpuCacheFs;
}): void {
  const state = readGpuCacheState(dir, fs);
  writeGpuCacheState(
    dir,
    { electron: electronVersion, gpu: state?.gpu ?? null, pendingClear: true },
    fs,
  );
}

export const GPU_CACHE_CHANNELS = {
  reportFailure: 'gpu:reportCompositorFailure',
  resetAndRestart: 'gpu:resetCacheAndRestart',
} as const;

interface InvokeEvent {
  sender: unknown;
}

/**
 * The renderer reports a broken compositor (the caches are cleared at the
 * next start even if nobody clicks), and the editor's error state offers to
 * clear them and restart now.
 */
export function registerGpuCacheIpc({
  ipcMain,
  assertTrusted,
  dir,
  electronVersion,
  restart,
}: {
  ipcMain: {
    handle(channel: string, listener: (event: InvokeEvent, ...args: unknown[]) => unknown): void;
  };
  assertTrusted(event: InvokeEvent): void;
  dir: () => string;
  electronVersion: string;
  restart(): Promise<void>;
}): void {
  ipcMain.handle(GPU_CACHE_CHANNELS.reportFailure, (event) => {
    assertTrusted(event);
    requestGpuCacheClear({ dir: dir(), electronVersion });
  });
  ipcMain.handle(GPU_CACHE_CHANNELS.resetAndRestart, async (event) => {
    assertTrusted(event);
    requestGpuCacheClear({ dir: dir(), electronVersion });
    await restart();
  });
}
