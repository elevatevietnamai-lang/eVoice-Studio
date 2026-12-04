import { useQuery } from '@tanstack/react-query';
import { apiJson, apiPath } from '@/lib/api/client';
import { useBgmMix } from '../bgm-mix';

/** What the media tracks need to know about the job on screen. */
export type TimelineMedia = {
  jobId: string;
  /** The job has a picture: show the Video track. */
  video: boolean;
  /** Language of the dubbed track to draw; none until one is generated. */
  lang?: string | null;
  /** Changes whenever that language is re-rendered. */
  revision?: string;
};

export type ClipPeaks = { duration: number; peaks: number[] };

export type Filmstrip = {
  interval: number;
  count: number;
  columns: number;
  rows: number;
  tile_width: number;
  tile_height: number;
  height: number;
  version: string;
  src: string;
};

const numbers = (value: unknown) =>
  Array.isArray(value)
    ? value.map(Number).filter((item) => Number.isFinite(item) && item >= 0)
    : [];

const job = (id: string) => encodeURIComponent(id);

/** Rendered-line waveforms of one dubbed language, by segment id. */
export function useDubPeaks(media: TimelineMedia | undefined) {
  const enabled = Boolean(media?.jobId && media.lang);
  const query = useQuery({
    queryKey: ['dub-peaks', media?.jobId, media?.lang, media?.revision],
    enabled,
    staleTime: Infinity,
    retry: false,
    queryFn: async ({ signal }) => {
      const response = await apiJson<{ segments?: Array<Record<string, unknown>> }>(
        `/dub/peaks/${job(media!.jobId)}?track=dub&lang=${encodeURIComponent(media!.lang!)}`,
        { signal },
      );
      const clips = new Map<string, ClipPeaks>();
      for (const line of response.segments || []) {
        const duration = Number(line.duration);
        if (typeof line.id !== 'string' || !(duration > 0)) continue;
        clips.set(line.id, { duration, peaks: numbers(line.peaks) });
      }
      return clips;
    },
  });
  return enabled ? query.data : undefined;
}

/** The AI background music: present or not, and its waveform. */
export function useBgmTrack(jobId: string | undefined) {
  const mix = useBgmMix();
  const known = jobId ? mix.revision[jobId] : undefined;
  const state = useQuery({
    queryKey: ['bgm-state', jobId, known],
    enabled: Boolean(jobId),
    staleTime: Infinity,
    retry: false,
    queryFn: ({ signal }) =>
      apiJson<{ has_track?: boolean; revision?: number }>(`/dub/bgm/state/${job(jobId!)}`, {
        signal,
      }),
  });
  const revision = state.data?.has_track ? Number(state.data.revision) || 0 : null;
  const peaks = useQuery({
    queryKey: ['bgm-peaks', jobId, revision],
    enabled: Boolean(jobId) && revision != null,
    staleTime: Infinity,
    retry: false,
    queryFn: async ({ signal }) => {
      const response = await apiJson<Record<string, unknown>>(
        `/dub/peaks/${job(jobId!)}?track=bgm`,
        { signal },
      );
      return { duration: Number(response.duration) || 0, peaks: numbers(response.peaks) };
    },
  });
  return revision == null ? undefined : peaks.data;
}

/** Filmstrip layout and sprite URL; the backend builds the sprite once. */
export function useFilmstrip(media: TimelineMedia | undefined, height: number) {
  const enabled = Boolean(media?.jobId && media.video);
  const query = useQuery({
    queryKey: ['dub-filmstrip', media?.jobId, height],
    enabled,
    staleTime: Infinity,
    retry: false,
    queryFn: async ({ signal }): Promise<Filmstrip | null> => {
      const response = await apiJson<Omit<Filmstrip, 'src'>>(
        `/dub/filmstrip/${job(media!.jobId)}?h=${height}`,
        { signal },
      );
      if (!(response.interval > 0) || !(response.tile_width > 0) || !(response.count > 0))
        return null;
      return {
        ...response,
        src: apiPath(
          `/dub/filmstrip/${job(media!.jobId)}/sprite.jpg?h=${height}&v=${encodeURIComponent(response.version)}`,
        ),
      };
    },
  });
  return enabled ? query.data || undefined : undefined;
}
