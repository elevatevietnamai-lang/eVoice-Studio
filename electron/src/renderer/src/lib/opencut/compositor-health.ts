/**
 * Whether OpenCut's GPU compositor actually draws.
 *
 * A broken WebGPU device (a lost device, or pipelines that fail to create,
 * as with a stale Dawn cache) leaves the compositor drawing nothing: the
 * preview stays black and an export would encode empty frames. The device is
 * created inside opencut-wasm, so it is watched where the wasm asks the
 * browser for it (`instrumentGlue`), and a readback of a known colour
 * (`probeCompositor`) is the check every export trusts.
 */

export type CompositorHealth =
  | { state: 'unknown' }
  | { state: 'ok' }
  | { state: 'broken'; reason: string };

/** Error message an export or preview rejects with when the compositor cannot draw. */
export const GPU_UNAVAILABLE = 'gpu_unavailable';

let health: CompositorHealth = { state: 'unknown' };
const listeners = new Set<(health: CompositorHealth) => void>();

export function compositorHealth(): CompositorHealth {
  return health;
}

function publish(next: CompositorHealth): void {
  health = next;
  for (const listener of listeners) listener(next);
}

/** A broken device never comes back in this page: the first failure stays. */
export function markCompositorBroken(reason: string): void {
  if (health.state === 'broken') return;
  console.error(`[compositor] GPU compositor unavailable: ${reason}`);
  publish({ state: 'broken', reason });
}

export function markCompositorOk(): void {
  if (health.state === 'unknown') publish({ state: 'ok' });
}

export function onCompositorHealth(listener: (health: CompositorHealth) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function resetCompositorHealthForTests(): void {
  health = { state: 'unknown' };
  listeners.clear();
}

interface WatchedDevice {
  lost?: Promise<{ reason?: string; message?: string }>;
  addEventListener?: (
    type: 'uncapturederror',
    listener: (event: { error?: { message?: string } }) => void,
  ) => void;
}

/** Marks the compositor broken when its device is lost or reports an error nobody caught. */
export function watchGpuDevice(device: unknown): void {
  const watched = device as WatchedDevice | null;
  if (!watched || typeof watched !== 'object') return;
  void watched.lost?.then((info) => {
    // wgpu destroys its device on purpose when it is dropped.
    if (info?.reason === 'destroyed') return;
    markCompositorBroken(`device lost: ${info?.message || info?.reason || 'unknown'}`);
  });
  // A listener, not `onuncapturederror`: wgpu sets that property for itself.
  watched.addEventListener?.('uncapturederror', (event) => {
    markCompositorBroken(`GPU error: ${event.error?.message ?? 'unknown'}`);
  });
}

const REQUEST_DEVICE = '__wbg_requestDevice_';

/**
 * The wasm-bindgen glue with its `requestDevice` import wrapped, so every
 * device the compositor gets is watched. The import's hash suffix changes
 * between opencut-wasm releases, so it is found by prefix.
 */
export function instrumentGlue<T extends Record<string, unknown>>(glue: T): T {
  const key = Object.keys(glue).find((name) => name.startsWith(REQUEST_DEVICE));
  if (!key) {
    console.warn(
      '[compositor] opencut-wasm has no requestDevice import; the GPU device is not watched',
    );
    return glue;
  }
  const original = glue[key] as (...args: unknown[]) => unknown;
  const wrapped = (...args: unknown[]) => {
    const result = original(...args);
    if (result && typeof (result as Promise<unknown>).then === 'function') {
      (result as Promise<unknown>).then(watchGpuDevice, () => undefined);
    }
    return result;
  };
  return { ...glue, [key]: wrapped };
}

/** Colour the probe draws; far from black so an empty frame never passes. */
export const PROBE_COLOR: readonly [number, number, number] = [255, 0, 255];
const PROBE_SIZE = 8;
const TOLERANCE = 24;

export interface ProbeCompositor {
  ensureInitialized(size: { width: number; height: number }): void;
  upload(texture: { id: string; source: OffscreenCanvas; width: number; height: number }): void;
  release(id: string): void;
  render(frame: unknown): void;
  canvas(): CanvasImageSource;
}

/** Reads one pixel of a canvas through a 2D canvas, the way the preview reads the compositor. */
function readCentre(source: CanvasImageSource): [number, number, number, number] {
  const canvas = new OffscreenCanvas(1, 1);
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('2d context unavailable');
  context.drawImage(source, PROBE_SIZE / 2 - 0.5, PROBE_SIZE / 2 - 0.5, 1, 1, 0, 0, 1, 1);
  const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;
  return [r, g, b, a];
}

/**
 * Draws a solid-colour layer through the compositor and reads it back. A
 * layer, not just a clear: a clear needs no pipeline, and pipelines are what
 * a stale cache breaks. Marks the health and returns whether it drew.
 */
export function probeCompositor(
  compositor: ProbeCompositor,
  read: (source: CanvasImageSource) => [number, number, number, number] = readCentre,
): boolean {
  if (health.state === 'broken') return false;
  const id = '__compositor_probe__';
  try {
    const source = new OffscreenCanvas(PROBE_SIZE, PROBE_SIZE);
    const context = source.getContext('2d');
    if (!context) throw new Error('2d context unavailable');
    context.fillStyle = `rgb(${PROBE_COLOR.join(',')})`;
    context.fillRect(0, 0, PROBE_SIZE, PROBE_SIZE);
    compositor.ensureInitialized({ width: PROBE_SIZE, height: PROBE_SIZE });
    compositor.upload({ id, source, width: PROBE_SIZE, height: PROBE_SIZE });
    compositor.render({
      width: PROBE_SIZE,
      height: PROBE_SIZE,
      clear: { color: [0, 0, 0, 0] },
      items: [
        {
          type: 'layer',
          textureId: id,
          transform: {
            centerX: PROBE_SIZE / 2,
            centerY: PROBE_SIZE / 2,
            width: PROBE_SIZE,
            height: PROBE_SIZE,
            rotationDegrees: 0,
            flipX: false,
            flipY: false,
          },
          opacity: 1,
          blendMode: 'normal',
          effectPassGroups: [],
          mask: null,
        },
      ],
    });
    const pixel = read(compositor.canvas());
    const drawn =
      pixel[3] > 255 - TOLERANCE &&
      PROBE_COLOR.every((value, index) => Math.abs(pixel[index] - value) <= TOLERANCE);
    if (!drawn) {
      markCompositorBroken(
        `readback check drew rgba(${pixel.join(',')}) instead of the test colour`,
      );
      return false;
    }
  } catch (error) {
    markCompositorBroken(
      `readback check failed: ${error instanceof Error ? error.message : String(error)}`,
    );
    return false;
  } finally {
    try {
      compositor.release(id);
    } catch {
      // Never uploaded, or the device is gone.
    }
  }
  // A device lost or an uncaught error while it drew counts too.
  if (compositorHealth().state === 'broken') return false;
  markCompositorOk();
  return true;
}
