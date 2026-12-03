import { formatTimestamp } from '@shared/utils/timeFormat';
import { HeadphonesIcon, LoaderCircleIcon, LockIcon, PlayIcon } from 'lucide-react';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  MIN_SEG_DUR,
  SNAP_PX,
  clampSegmentEdit,
  detectOverlaps,
  lintSegments,
  nearestOnset,
  snapCandidates,
  snapTime,
  visibleSegmentRange,
} from '@shared/utils/timeline';
import type { TimingIssue } from '@shared/utils/timeline';
import { cn } from '@/lib/utils';
import { requestPlaybackRange } from '@/lib/audio/playback-clock';
import type { DubSegment } from '../dub-session';
import {
  deleteDubSegment,
  deleteDubSegments,
  moveDubSegmentsBy,
  moveResizeDubSegment,
} from '../dub-session';
import { groupMoveBounds } from './timeline-view';

type Gesture = {
  index: number;
  id: string;
  mode: 'start' | 'end' | 'move';
  pointerId: number;
  x: number;
  start: number;
  end: number;
  /** Group drag: every selected line moves with this one. */
  group?: ReadonlySet<string>;
};

type Live = { id: string; index: number; start: number; end: number };

/** A group drag in progress: `ids` are shown shifted by `delta` seconds. */
type Shift = { id: string; ids: ReadonlySet<string>; delta: number };

type Draw = {
  pointerId: number;
  x: number;
  time: number;
  drawing: boolean;
  /** Shift+drag on empty space selects the lines it covers. */
  marquee: boolean;
};

/** Length of a line added by double-clicking empty space. */
const DEFAULT_NEW_SEGMENT_S = 2;
/** Pointer travel before a press on empty space draws a new line. */
const DRAW_THRESHOLD_PX = 4;

const formatTime = (seconds: number) => formatTimestamp(seconds, { decimals: 1 });

/**
 * Subtitle lane: one box per segment, positioned in px from the workspace's
 * zoom. Only segments inside the visible window (plus the focused, selected
 * and dragged ones, so roving focus and pointer capture survive) are
 * mounted, which keeps a 2000-line job cheap to scroll and drag.
 */
export function TrackSubtitles({
  segments,
  issues,
  overlaps,
  issueText,
  disabled,
  duration,
  mediaEnd,
  onsets,
  pxPerSec,
  viewStart,
  viewEnd,
  playheadTime,
  playbackSource,
  previewingId,
  selectedId,
  group,
  focusId,
  editMode,
  resizeMode,
  segmentRefs,
  pendingFocus,
  onEditModeChange,
  onFocusChange,
  onSelectAndFocus,
  onSelect,
  onGroupChange,
  onSeek,
  onCreate,
  onPreviewSegment,
}: {
  segments: DubSegment[];
  issues: Map<string, TimingIssue[]>;
  overlaps: Set<string>;
  issueText: (issue: TimingIssue) => string;
  disabled: boolean;
  duration: number;
  mediaEnd: number;
  onsets: number[];
  pxPerSec: number;
  viewStart: number;
  viewEnd: number;
  playheadTime: number;
  playbackSource: string;
  previewingId?: string | null;
  selectedId: string | null;
  /** Lines selected together (box, Ctrl/⌘+click or Shift+click). */
  group: ReadonlySet<string>;
  focusId: string | null;
  editMode: boolean;
  resizeMode: 'speed' | 'slot';
  segmentRefs: React.MutableRefObject<Map<string, HTMLDivElement>>;
  pendingFocus: React.MutableRefObject<string | null>;
  onEditModeChange: (value: boolean | ((current: boolean) => boolean)) => void;
  onFocusChange: (id: string) => void;
  onSelectAndFocus: (id: string) => void;
  onSelect: (id: string) => void;
  onGroupChange: (ids: ReadonlySet<string>) => void;
  onSeek: (time: number) => void;
  /** Add a line over [start, end]; the workspace fits it into the gap. */
  onCreate: (start: number, end: number) => void;
  onPreviewSegment?: (segment: DubSegment) => void;
}) {
  const { t } = useTranslation();
  const gesture = useRef<Gesture | null>(null);
  const liveRef = useRef<Live | null>(null);
  const [live, setLive] = useState<Live | null>(null);
  const draw = useRef<Draw | null>(null);
  const [ghost, setGhost] = useState<{ start: number; end: number; marquee: boolean } | null>(null);
  const shiftRef = useRef<Shift | null>(null);
  const [shift, setShift] = useState<Shift | null>(null);

  useLayoutEffect(() => {
    const id = pendingFocus.current;
    if (!id) return;
    const element = segmentRefs.current.get(id);
    if (!element) return;
    pendingFocus.current = null;
    element.focus({ preventScroll: true });
  });

  // While dragging, re-lint only the dragged segment and its neighbours.
  const liveCheck = useMemo(() => {
    if (!live) return null;
    const from = Math.max(0, live.index - 1);
    const slice = segments
      .slice(from, live.index + 2)
      .map((segment) =>
        segment.id === live.id ? { ...segment, start: live.start, end: live.end } : segment,
      );
    return {
      ids: new Set(slice.map((segment) => segment.id)),
      issues: lintSegments(slice, { duration: mediaEnd }),
      overlaps: detectOverlaps(slice),
    };
  }, [live, mediaEnd, segments]);
  const issuesOf = (id: string) =>
    (liveCheck?.ids.has(id) ? liveCheck.issues.get(id) : issues.get(id)) || [];
  const overlapping = (id: string) =>
    liveCheck?.ids.has(id) ? liveCheck.overlaps.has(id) : overlaps.has(id);

  const rovingIndex = Math.max(
    0,
    segments.findIndex((segment) => segment.id === focusId),
  );
  const buffer = Math.max(2, 200 / pxPerSec);
  const [lo, hi] = useMemo(
    () => visibleSegmentRange(segments, viewStart, viewEnd, buffer),
    [buffer, segments, viewEnd, viewStart],
  );
  const indices = useMemo(() => {
    const list: number[] = [];
    for (let index = lo; index < hi; index += 1) list.push(index);
    const pinned = [selectedId, live?.id, shift?.id]
      .map((id) => (id ? segments.findIndex((segment) => segment.id === id) : -1))
      .concat(segments.length ? [rovingIndex] : [])
      .filter((index) => index >= 0 && (index < lo || index >= hi));
    return [...new Set([...list, ...pinned])].sort((a, b) => a - b);
  }, [hi, live?.id, lo, rovingIndex, segments, selectedId, shift?.id]);

  const idsBetween = (from: number, to: number) =>
    new Set(segments.slice(Math.min(from, to), Math.max(from, to) + 1).map((item) => item.id));

  const begin = (event: React.PointerEvent<HTMLDivElement>, index: number) => {
    if (disabled || event.button !== 0) return;
    const segment = segments[index];
    if (event.ctrlKey || event.metaKey) {
      // Ctrl/⌘+click adds or removes a line; the selected line joins too.
      const next = new Set(group);
      if (!next.size && selectedId && selectedId !== segment.id) next.add(selectedId);
      if (next.has(segment.id)) next.delete(segment.id);
      else next.add(segment.id);
      onGroupChange(next);
      // Removing the selected line hands the selection to one still picked.
      if (segment.id === selectedId && next.size) {
        const keep = segments.find((item) => next.has(item.id));
        if (keep) onSelect(keep.id);
      }
      return;
    }
    if (event.shiftKey) {
      const anchor = segments.findIndex((item) => item.id === selectedId);
      onGroupChange(idsBetween(anchor < 0 ? index : anchor, index));
      return;
    }
    const grouped = group.size > 1 && group.has(segment.id);
    if (!grouped && group.size) onGroupChange(new Set());
    if (segment.locked) {
      onSelect(segment.id);
      return;
    }
    if ((segment.end - segment.start) * pxPerSec < 16) return;
    const edge = (event.target as HTMLElement).dataset.edge;
    gesture.current = {
      index,
      id: segment.id,
      mode: edge === 'start' ? 'start' : edge === 'end' ? 'end' : 'move',
      pointerId: event.pointerId,
      x: event.clientX,
      start: segment.start,
      end: segment.end,
    };
    if (grouped && gesture.current.mode === 'move') gesture.current.group = group;
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      /* Pointer capture is absent in some embedded/test DOMs. */
    }
    onSelect(segment.id);
  };

  const moveGroup = (event: React.PointerEvent<HTMLDivElement>, active: Gesture) => {
    const ids = active.group!;
    let delta = (event.clientX - active.x) / pxPerSec;
    if (!event.altKey) {
      const candidates = snapCandidates({
        onsets,
        playhead: playheadTime,
        pxPerSec,
        t: active.start + delta,
      });
      const result = snapTime(active.start + delta, candidates, SNAP_PX / pxPerSec);
      if (result.candidate != null) delta = result.time - active.start;
    }
    const bounds = groupMoveBounds(segments, ids, duration, event.altKey);
    delta = Math.min(bounds.max, Math.max(bounds.min, delta));
    shiftRef.current = { id: active.id, ids, delta };
    setShift(shiftRef.current);
  };

  const move = (event: React.PointerEvent<HTMLDivElement>) => {
    const active = gesture.current;
    if (!active || !pxPerSec) return;
    if (active.group) {
      moveGroup(event, active);
      return;
    }
    const delta = (event.clientX - active.x) / pxPerSec;
    const proposed =
      active.mode === 'move'
        ? { start: active.start + delta, end: active.end + delta }
        : active.mode === 'start'
          ? { start: active.start + delta, end: active.end }
          : { start: active.start, end: active.end + delta };
    let snapped = proposed;
    if (!event.altKey) {
      const edge = active.mode === 'end' ? proposed.end : proposed.start;
      const candidates = snapCandidates({
        onsets,
        prevEnd: segments[active.index - 1]?.end,
        nextStart: segments[active.index + 1]?.start,
        playhead: playheadTime,
        pxPerSec,
        t: edge,
      });
      const result = snapTime(edge, candidates, SNAP_PX / pxPerSec);
      if (result.candidate != null) {
        if (active.mode === 'move') {
          const length = active.end - active.start;
          snapped = { start: result.time, end: result.time + length };
        } else if (active.mode === 'start') snapped = { ...proposed, start: result.time };
        else snapped = { ...proposed, end: result.time };
      }
    }
    const next = clampSegmentEdit(segments, active.index, active.mode, snapped, {
      allowOverlap: event.altKey,
      duration,
    });
    liveRef.current = { id: active.id, index: active.index, ...next };
    setLive(liveRef.current);
  };

  const finish = (event: React.PointerEvent<HTMLDivElement>, commit = true) => {
    const active = gesture.current;
    gesture.current = null;
    const current = liveRef.current;
    const moved = shiftRef.current;
    if (commit && active?.group && moved?.id === active.id)
      moveDubSegmentsBy(moved.ids, moved.delta, duration);
    else if (commit && active && current?.id === active.id)
      moveResizeDubSegment(
        active.id,
        { start: current.start, end: current.end },
        { keepSpeed: resizeMode === 'slot' && active.mode !== 'move' },
      );
    liveRef.current = null;
    setLive(null);
    shiftRef.current = null;
    setShift(null);
    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId))
        event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      /* Pointer capture is absent in some embedded/test DOMs. */
    }
  };

  const nudge = (event: React.KeyboardEvent<HTMLDivElement>, index: number) => {
    const segment = segments[index];
    if (disabled) return;
    if (event.key === 'Escape' && !editMode && group.size) {
      event.preventDefault();
      event.stopPropagation();
      onGroupChange(new Set());
      return;
    }
    if (
      (event.key === 'Delete' || event.key === 'Backspace') &&
      group.size > 1 &&
      group.has(segment.id)
    ) {
      // Delete the whole selection; locked lines stay.
      event.preventDefault();
      event.stopPropagation();
      const doomed = new Set(
        segments.filter((item) => group.has(item.id) && !item.locked).map((item) => item.id),
      );
      const survivor =
        segments.slice(index + 1).find((item) => !doomed.has(item.id)) ||
        segments
          .slice(0, index)
          .reverse()
          .find((item) => !doomed.has(item.id));
      deleteDubSegments(doomed);
      onGroupChange(new Set());
      if (survivor) onSelectAndFocus(survivor.id);
      return;
    }
    // A locked line still takes focus, selection and Enter, but no edits.
    if (segment.locked && ['Delete', 'Backspace', 's', 'S'].includes(event.key)) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (segment.locked && editMode && ['ArrowLeft', 'ArrowRight'].includes(event.key)) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      event.stopPropagation();
      const neighbor = segments[index + 1] || segments[index - 1];
      deleteDubSegment(segment.id);
      if (neighbor) onSelectAndFocus(neighbor.id);
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      onEditModeChange((active) => !active);
      return;
    }
    if (event.key === 'Escape' && editMode) {
      event.preventDefault();
      event.stopPropagation();
      onEditModeChange(false);
      return;
    }
    if (event.key.toLowerCase() === 's') {
      event.preventDefault();
      event.stopPropagation();
      const adjustEnd = event.shiftKey;
      const onset = nearestOnset(adjustEnd ? segment.end : segment.start, onsets);
      if (onset == null) return;
      const next = clampSegmentEdit(
        segments,
        index,
        adjustEnd ? 'end' : 'start',
        adjustEnd ? { start: segment.start, end: onset } : { start: onset, end: segment.end },
        { duration },
      );
      moveResizeDubSegment(segment.id, next, { keepSpeed: resizeMode === 'slot' });
      return;
    }
    if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    const direction = event.key === 'ArrowLeft' ? -1 : 1;
    if (!editMode) {
      const next = segments[index + direction];
      if (!next) return;
      if (event.shiftKey) {
        // Shift+arrow grows the group from the keyboard.
        const grown = new Set(group.size ? group : [segment.id]);
        grown.add(next.id);
        onGroupChange(grown);
        onFocusChange(next.id);
        segmentRefs.current.get(next.id)?.focus({ preventScroll: true });
        return;
      }
      onSelectAndFocus(next.id);
      return;
    }
    const amount = (event.ctrlKey || event.metaKey ? 0.1 : 0.01) * direction;
    const mode = event.altKey ? 'move' : event.shiftKey ? 'end' : 'start';
    const next = clampSegmentEdit(
      segments,
      index,
      mode,
      mode === 'move'
        ? { start: segment.start + amount, end: segment.end + amount }
        : mode === 'end'
          ? { start: segment.start, end: segment.end + amount }
          : { start: segment.start + amount, end: segment.end },
      { duration },
    );
    moveResizeDubSegment(segment.id, next, { keepSpeed: resizeMode === 'slot' && mode !== 'move' });
  };

  const timeAt = (event: React.MouseEvent<HTMLDivElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    return Math.min(duration, Math.max(0, (event.clientX - bounds.left) / pxPerSec));
  };
  const onEmpty = (event: React.MouseEvent) =>
    !(event.target as HTMLElement).closest('[data-timeline-segment]');

  return (
    <div
      role="listbox"
      aria-label={t('segmentEditing.track_subtitles')}
      aria-orientation="horizontal"
      aria-multiselectable="true"
      data-timeline-track="subtitles"
      // Empty space: click seeks, drag draws a new line, double-click adds one.
      onPointerDown={(event) => {
        if (event.button !== 0 || !onEmpty(event)) return;
        draw.current = {
          pointerId: event.pointerId,
          x: event.clientX,
          time: timeAt(event),
          drawing: false,
          marquee: event.shiftKey,
        };
        try {
          event.currentTarget.setPointerCapture(event.pointerId);
        } catch {
          /* Pointer capture is absent in some embedded/test DOMs. */
        }
      }}
      onPointerMove={(event) => {
        const active = draw.current;
        if (!active || active.pointerId !== event.pointerId) return;
        if (!active.drawing && Math.abs(event.clientX - active.x) < DRAW_THRESHOLD_PX) return;
        if (disabled && !active.marquee) return;
        active.drawing = true;
        const time = timeAt(event);
        setGhost({
          start: Math.min(active.time, time),
          end: Math.max(active.time, time),
          marquee: active.marquee,
        });
      }}
      onPointerUp={(event) => {
        const active = draw.current;
        if (!active || active.pointerId !== event.pointerId) return;
        draw.current = null;
        setGhost(null);
        try {
          if (event.currentTarget.hasPointerCapture(event.pointerId))
            event.currentTarget.releasePointerCapture(event.pointerId);
        } catch {
          /* Pointer capture is absent in some embedded/test DOMs. */
        }
        if (!active.drawing) {
          if (group.size) onGroupChange(new Set());
          onSeek(active.time);
          return;
        }
        const time = timeAt(event);
        const start = Math.min(active.time, time);
        const end = Math.max(active.time, time);
        if (active.marquee) {
          onGroupChange(
            new Set(
              segments
                .filter((segment) => segment.end > start && segment.start < end)
                .map((segment) => segment.id),
            ),
          );
          return;
        }
        if (end - start >= MIN_SEG_DUR) onCreate(start, end);
      }}
      onPointerCancel={() => {
        draw.current = null;
        setGhost(null);
      }}
      onDoubleClick={(event) => {
        if (disabled || !onEmpty(event)) return;
        const time = timeAt(event);
        onCreate(time, time + DEFAULT_NEW_SEGMENT_S);
      }}
      className="relative h-14 touch-none border-b border-border/40"
      style={{ width: duration * pxPerSec }}
    >
      {ghost && (
        <span
          aria-hidden="true"
          data-timeline-ghost={ghost.marquee ? 'marquee' : 'draw'}
          className={cn(
            'pointer-events-none absolute rounded-sm border border-dashed',
            ghost.marquee
              ? 'inset-y-0.5 z-10 border-foreground/60 bg-foreground/5'
              : 'top-2 h-10 border-primary bg-primary/15',
          )}
          style={{ left: ghost.start * pxPerSec, width: (ghost.end - ghost.start) * pxPerSec }}
        />
      )}
      {indices.map((index) => {
        const committed = segments[index];
        const shifted = shift && shift.ids.has(committed.id) && !committed.locked;
        const segment =
          live?.id === committed.id
            ? { ...committed, start: live.start, end: live.end }
            : shifted
              ? {
                  ...committed,
                  start: committed.start + shift.delta,
                  end: committed.end + shift.delta,
                }
              : committed;
        const inGroup = group.has(segment.id);
        const list = issuesOf(segment.id);
        const overlap = overlapping(segment.id);
        const px = (segment.end - segment.start) * pxPerSec;
        return (
          <div
            key={segment.id}
            ref={(element) => {
              if (element) segmentRefs.current.set(segment.id, element);
              else segmentRefs.current.delete(segment.id);
            }}
            role="option"
            tabIndex={index === rovingIndex ? 0 : -1}
            data-timeline-segment={segment.id}
            data-locked={segment.locked ? '' : undefined}
            aria-label={[
              `${t('clone.text_label')} ${index + 1}, ${formatTime(segment.start)} - ${formatTime(segment.end)}`,
              ...(segment.locked ? [t('segmentEditing.locked')] : []),
              ...list.map(issueText),
            ].join('. ')}
            title={list.map(issueText).join('\n') || undefined}
            data-timing-issue={
              list.some((issue) => issue.severity === 'error')
                ? 'error'
                : list.length
                  ? 'warn'
                  : undefined
            }
            aria-selected={selectedId === segment.id || inGroup}
            data-grouped={inGroup ? '' : undefined}
            onClick={(event) => {
              // Modifier clicks only change the group (handled on press).
              if (event.ctrlKey || event.metaKey || event.shiftKey) return;
              onSelectAndFocus(segment.id);
            }}
            onDoubleClick={() => requestPlaybackRange(playbackSource, segment.start, segment.end)}
            onKeyDown={(event) => nudge(event, index)}
            onFocus={() => onFocusChange(segment.id)}
            onBlur={(event) => {
              if (!event.currentTarget.parentElement?.contains(event.relatedTarget))
                onEditModeChange(false);
            }}
            onPointerDown={(event) => begin(event, index)}
            onPointerMove={move}
            onPointerUp={finish}
            onPointerCancel={(event) => finish(event, false)}
            className={cn(
              'absolute top-2 flex h-10 min-w-0 cursor-grab items-center overflow-hidden rounded-sm bg-primary/30 px-0 text-[11px] font-medium text-foreground outline-none transition-[box-shadow,background-color] active:cursor-grabbing focus-visible:ring-[3px] focus-visible:ring-ring/50',
              selectedId === segment.id && 'border-primary/70 bg-primary/35 shadow-sm',
              inGroup && 'bg-primary/45 shadow-[inset_0_0_0_2px_var(--color-primary)]',
              focusId === segment.id &&
                editMode &&
                'ring-2 ring-primary ring-offset-1 ring-offset-background',
              list.length > 0 && !overlap && 'border border-warning bg-warning/25',
              overlap && 'border-destructive bg-destructive/20',
              segment.locked && 'cursor-default active:cursor-default',
            )}
            style={{ left: segment.start * pxPerSec, width: px }}
          >
            {px >= 24 && !segment.locked && (
              <span
                data-edge="start"
                aria-hidden="true"
                className="absolute inset-y-0 left-0 w-1.5 cursor-ew-resize bg-foreground/15"
              />
            )}
            {segment.locked && px >= 30 && (
              <LockIcon aria-hidden="true" className="pointer-events-none ml-1 size-3 shrink-0" />
            )}
            {px >= 18 && <span className="pointer-events-none truncate px-1">{index + 1}</span>}
            {selectedId === segment.id && px > 60 && (
              <span className="ml-auto flex shrink-0 gap-0.5">
                <button
                  type="button"
                  aria-label={`${t('player.play')} ${index + 1}`}
                  title={t('player.play')}
                  className="flex size-5 items-center justify-center rounded-sm bg-background/75 text-foreground shadow-sm hover:bg-background"
                  onPointerDown={(event) => event.stopPropagation()}
                  onClick={(event) => {
                    event.stopPropagation();
                    requestPlaybackRange(playbackSource, segment.start, segment.end);
                  }}
                >
                  <PlayIcon className="size-3 fill-current" />
                </button>
                {onPreviewSegment && px > 100 && (
                  <button
                    type="button"
                    aria-label={t('dub.live_preview')}
                    title={t('dub.live_preview')}
                    disabled={Boolean(previewingId)}
                    className="flex size-5 items-center justify-center rounded-sm bg-background/75 text-foreground shadow-sm hover:bg-background disabled:opacity-50"
                    onPointerDown={(event) => event.stopPropagation()}
                    onClick={(event) => {
                      event.stopPropagation();
                      onPreviewSegment(segment);
                    }}
                  >
                    {previewingId === segment.id ? (
                      <LoaderCircleIcon className="size-3 animate-spin" />
                    ) : (
                      <HeadphonesIcon className="size-3" />
                    )}
                  </button>
                )}
              </span>
            )}
            {px >= 24 && !segment.locked && (
              <span
                data-edge="end"
                aria-hidden="true"
                className="absolute inset-y-0 right-0 w-1.5 cursor-ew-resize bg-foreground/15"
              />
            )}
          </div>
        );
      })}
    </div>
  );
}
