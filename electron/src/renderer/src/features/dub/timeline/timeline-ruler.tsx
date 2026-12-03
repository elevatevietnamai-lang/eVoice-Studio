import { formatTimestamp } from '@shared/utils/timeFormat';
import { useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { rulerStep, rulerTicks } from './timeline-view';

/**
 * Time ruler: ticks for the visible window only, click to seek, drag to
 * scrub. Seeking goes through the caller so the playback clock stays the
 * one source of truth for the playhead.
 */
export function TimelineRuler({
  pxPerSec,
  viewStart,
  viewEnd,
  duration,
  time,
  onSeek,
}: {
  pxPerSec: number;
  time: number;
  viewStart: number;
  viewEnd: number;
  duration: number;
  onSeek: (time: number) => void;
}) {
  const { t } = useTranslation();
  const scrubbing = useRef<number | null>(null);
  const ticks = useMemo(
    () => rulerTicks(pxPerSec, viewStart, Math.min(duration, viewEnd)),
    [duration, pxPerSec, viewEnd, viewStart],
  );
  const decimals = rulerStep(pxPerSec).major < 1 ? 1 : 0;
  const timeAt = (event: React.PointerEvent<HTMLDivElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    return Math.min(duration, Math.max(0, (event.clientX - bounds.left) / pxPerSec));
  };

  return (
    <div
      role="slider"
      tabIndex={0}
      aria-label={t('segmentEditing.ruler')}
      aria-valuemin={0}
      aria-valuemax={Math.round(duration * 10) / 10}
      aria-valuenow={Math.round(time * 10) / 10}
      aria-valuetext={formatTimestamp(time, { decimals: 1 })}
      onKeyDown={(event) => {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
        event.preventDefault();
        const step = (event.shiftKey ? 5 : 1) * (event.key === 'ArrowLeft' ? -1 : 1);
        onSeek(Math.min(duration, Math.max(0, time + step)));
      }}
      data-timeline-ruler=""
      className="relative h-6 cursor-col-resize touch-none select-none outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 border-b border-border/50 text-[10px] text-muted-foreground tabular-nums"
      style={{ width: duration * pxPerSec }}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        scrubbing.current = event.pointerId;
        try {
          event.currentTarget.setPointerCapture(event.pointerId);
        } catch {
          /* Pointer capture is absent in some embedded/test DOMs. */
        }
        onSeek(timeAt(event));
      }}
      onPointerMove={(event) => {
        if (scrubbing.current === event.pointerId) onSeek(timeAt(event));
      }}
      onPointerUp={(event) => {
        scrubbing.current = null;
        try {
          if (event.currentTarget.hasPointerCapture(event.pointerId))
            event.currentTarget.releasePointerCapture(event.pointerId);
        } catch {
          /* Pointer capture is absent in some embedded/test DOMs. */
        }
      }}
      onPointerCancel={() => {
        scrubbing.current = null;
      }}
    >
      {ticks.map((tick) => (
        <span
          key={tick.time}
          aria-hidden="true"
          className={
            tick.major
              ? 'pointer-events-none absolute bottom-0 h-2.5 w-px bg-muted-foreground/60'
              : 'pointer-events-none absolute bottom-0 h-1 w-px bg-muted-foreground/35'
          }
          style={{ left: tick.time * pxPerSec }}
        />
      ))}
      {ticks
        .filter((tick) => tick.major)
        .map((tick) => (
          <span
            key={`label-${tick.time}`}
            aria-hidden="true"
            className="pointer-events-none absolute top-0.5 pl-1 font-mono"
            style={{ left: tick.time * pxPerSec }}
          >
            {formatTimestamp(tick.time, { decimals })}
          </span>
        ))}
    </div>
  );
}
