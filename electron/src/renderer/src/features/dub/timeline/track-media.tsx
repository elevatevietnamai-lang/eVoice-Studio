import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { visibleSegmentRange } from '@shared/utils/timeline';
import { cn } from '@/lib/utils';
import type { DubSegment } from '../dub-session';
import type { ClipPeaks, Filmstrip } from './use-timeline-media';

/** Waveform bars as one SVG path, stretched to the box it sits in. */
function PeaksPath({ peaks, scale = 1 }: { peaks: number[]; scale?: number }) {
  const path = useMemo(() => {
    let d = '';
    for (let index = 0; index < peaks.length; index += 1) {
      const amplitude = Math.min(1, Math.max(0.03, peaks[index] * scale));
      d += `M${index} ${(1 - amplitude).toFixed(3)}h0.7v${(amplitude * 2).toFixed(3)}h-0.7z`;
    }
    return d;
  }, [peaks, scale]);
  return (
    <svg
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 size-full"
      viewBox={`0 0 ${Math.max(1, peaks.length)} 2`}
      preserveAspectRatio="none"
    >
      <path d={path} fill="currentColor" />
    </svg>
  );
}

type FitKind = 'fits' | 'adjusted' | 'overflows' | 'stale';

const fitKind = (segment: DubSegment): FitKind => {
  const status = segment.fit_status?.status;
  if (!status) return 'stale';
  if (status === 'overflows') return 'overflows';
  return status === 'fits' ? 'fits' : 'adjusted';
};

const FIT_CLASS: Record<FitKind, string> = {
  fits: 'border-primary/60 bg-primary/20 text-primary',
  adjusted: 'border-warning/70 bg-warning/20 text-warning',
  overflows: 'border-destructive/80 bg-destructive/20 text-destructive',
  stale: 'border-border bg-muted/40 text-muted-foreground',
};

/**
 * Dubbed-audio lane: each rendered line at its start, as long as the audio
 * really is, coloured by how it fit its slot (fit_status). A line edited
 * since it was rendered shows grey until the next generate.
 */
export function TrackDubAudio({
  segments,
  clips,
  duration,
  pxPerSec,
  viewStart,
  viewEnd,
}: {
  segments: DubSegment[];
  clips: Map<string, ClipPeaks> | undefined;
  duration: number;
  pxPerSec: number;
  viewStart: number;
  viewEnd: number;
}) {
  const { t } = useTranslation();
  // Audio can run past its slot, so look a little further left for clips.
  const [lo, hi] = useMemo(
    () => visibleSegmentRange(segments, viewStart - 30, viewEnd, Math.max(2, 200 / pxPerSec)),
    [pxPerSec, segments, viewEnd, viewStart],
  );
  const shown = segments.slice(lo, hi).filter((segment) => clips?.has(segment.id));
  return (
    <div
      data-timeline-track="dub"
      className="relative h-10 overflow-hidden border-b border-border/40"
      style={{ width: duration * pxPerSec }}
    >
      {shown.map((segment) => {
        const clip = clips!.get(segment.id)!;
        const kind = fitKind(segment);
        const label = t(`segmentEditing.dub_clip_${kind}`, {
          seconds: (segment.fit_status?.overflow_s ?? 0).toFixed(1),
        });
        return (
          <div
            key={segment.id}
            data-dub-clip={segment.id}
            data-fit={kind}
            title={label}
            aria-label={label}
            role="img"
            className={cn('absolute top-1 h-8 rounded-sm border', FIT_CLASS[kind])}
            style={{
              left: segment.start * pxPerSec,
              width: Math.max(1, clip.duration * pxPerSec),
            }}
          >
            <PeaksPath peaks={clip.peaks} />
          </div>
        );
      })}
    </div>
  );
}

/** Height of a filmstrip frame on screen; the sprite is fetched at this height. */
export const FILMSTRIP_HEIGHT = 40;

/**
 * Video lane: one sprite frame per slot of the filmstrip, skipping frames
 * when zoomed out so they never overlap; only the visible window is drawn.
 */
export function TrackVideo({
  filmstrip,
  duration,
  pxPerSec,
  viewStart,
  viewEnd,
}: {
  filmstrip: Filmstrip | undefined;
  duration: number;
  pxPerSec: number;
  viewStart: number;
  viewEnd: number;
}) {
  const tiles = useMemo(() => {
    if (!filmstrip) return [];
    const scale = FILMSTRIP_HEIGHT / filmstrip.tile_height;
    const frameWidth = filmstrip.tile_width * scale;
    const slot = filmstrip.interval * pxPerSec;
    const step = Math.max(1, Math.ceil(frameWidth / slot));
    const first = Math.max(0, Math.floor(viewStart / filmstrip.interval / step) * step);
    const list = [];
    for (
      let frame = first;
      frame < filmstrip.count && frame * filmstrip.interval <= viewEnd;
      frame += step
    ) {
      list.push({
        frame,
        left: frame * slot,
        width: Math.min(frameWidth, step * slot),
        x: (frame % filmstrip.columns) * frameWidth,
        y: Math.floor(frame / filmstrip.columns) * FILMSTRIP_HEIGHT,
        size: `${filmstrip.columns * frameWidth}px ${filmstrip.rows * FILMSTRIP_HEIGHT}px`,
      });
    }
    return list;
  }, [filmstrip, pxPerSec, viewEnd, viewStart]);
  return (
    <div
      data-timeline-track="video"
      className="relative h-11 overflow-hidden border-b border-border/40 bg-muted/30"
      style={{ width: duration * pxPerSec }}
    >
      {filmstrip &&
        tiles.map((tile) => (
          <span
            key={tile.frame}
            aria-hidden="true"
            data-film-frame={tile.frame}
            className="pointer-events-none absolute top-0.5 bg-no-repeat"
            style={{
              left: tile.left,
              width: tile.width,
              height: FILMSTRIP_HEIGHT,
              backgroundImage: `url("${filmstrip.src}")`,
              backgroundSize: tile.size,
              backgroundPosition: `${-tile.x}px ${-tile.y}px`,
            }}
          />
        ))}
    </div>
  );
}

/**
 * Music lane: the AI background track from 0 s, its waveform scaled by the
 * mix gain (flat and grey when muted). Only the visible part is drawn.
 */
export function TrackBgm({
  bgm,
  gain,
  muted,
  duration,
  pxPerSec,
  viewStart,
  viewEnd,
}: {
  bgm: ClipPeaks;
  gain: number;
  muted: boolean;
  duration: number;
  pxPerSec: number;
  viewStart: number;
  viewEnd: number;
}) {
  const { t } = useTranslation();
  const length = Math.min(duration, bgm.duration);
  const perPeak = bgm.peaks.length ? bgm.duration / bgm.peaks.length : 1;
  const first = Math.max(0, Math.floor(Math.max(0, viewStart) / perPeak));
  const last = Math.min(bgm.peaks.length, Math.ceil(Math.min(length, viewEnd) / perPeak) + 1);
  const visible = useMemo(() => bgm.peaks.slice(first, last), [bgm.peaks, first, last]);
  return (
    <div
      data-timeline-track="bgm"
      className="relative h-12 overflow-hidden border-b border-border/40"
      style={{ width: duration * pxPerSec }}
    >
      <div
        role="img"
        aria-label={t(muted ? 'segmentEditing.music_muted' : 'segmentEditing.track_music')}
        data-muted={muted ? '' : undefined}
        className={cn(
          'absolute top-1 h-10 rounded-sm border',
          muted
            ? 'border-border bg-muted/40 text-muted-foreground'
            : 'border-chart-2/60 bg-chart-2/15 text-chart-2',
        )}
        style={{ left: 0, width: length * pxPerSec }}
      >
        {last > first && (
          <span
            className="absolute inset-y-0"
            style={{ left: first * perPeak * pxPerSec, width: (last - first) * perPeak * pxPerSec }}
          >
            <PeaksPath peaks={visible} scale={muted ? 0 : Math.max(0.15, gain / 0.35)} />
          </span>
        )}
      </div>
    </div>
  );
}
