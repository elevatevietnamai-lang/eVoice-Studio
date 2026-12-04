import { Store } from '@tanstack/store';
import { useStore } from '@tanstack/react-store';

/**
 * AI background-music mix settings shared by the music panel (which exports
 * with them) and the timeline's Music track (which shows and edits them).
 * `revision` counts finished generations per job so the timeline refetches
 * the new track's waveform.
 */
export type BgmMix = { gain: number; muted: boolean; revision: Record<string, number> };

export const DEFAULT_BGM_GAIN = 0.35;

export const bgmMix = new Store<BgmMix>({ gain: DEFAULT_BGM_GAIN, muted: false, revision: {} });
export const useBgmMix = () => useStore(bgmMix);

export function setBgmGain(gain: number) {
  const value = Math.min(1, Math.max(0, Number.isFinite(gain) ? gain : DEFAULT_BGM_GAIN));
  bgmMix.setState((mix) => ({ ...mix, gain: value }));
}

export function setBgmMuted(muted: boolean) {
  bgmMix.setState((mix) => ({ ...mix, muted }));
}

export function noteBgmRevision(jobId: string, revision: number) {
  bgmMix.setState((mix) => ({ ...mix, revision: { ...mix.revision, [jobId]: revision } }));
}

/** The music gain an export should use: muted exports carry no music. */
export const exportBgmGain = (mix: Pick<BgmMix, 'gain' | 'muted'>) => (mix.muted ? 0 : mix.gain);
