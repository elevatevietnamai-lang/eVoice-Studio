import { formatTimestamp } from '@shared/utils/timeFormat';
import {
  EyeIcon,
  EyeOffIcon,
  GaugeIcon,
  KeyboardIcon,
  LockIcon,
  LockOpenIcon,
  MaximizeIcon,
  PlusIcon,
  ScissorsIcon,
  TriangleAlertIcon,
  ZoomInIcon,
  ZoomOutIcon,
} from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { detectOverlaps, estimateTimingDrift, lintSegments } from '@shared/utils/timeline';
import type { TimingIssue } from '@shared/utils/timeline';
import { Volume2 as Volume2Shape, VolumeX as VolumeXShape } from 'lucide';
import { Button } from '@/components/ui/button';
import { MorphIcon } from '@/components/ui/morph-icon';
import {
  requestPlaybackPause,
  requestPlaybackSeek,
  requestPlaybackToggle,
  usePlaybackClock,
} from '@/lib/audio/playback-clock';
import type { DubSegment } from '../dub-session';
import {
  addDubSegmentAt,
  setDubSegmentsLocked,
  shiftScaleDubSegments,
  splitDubSegmentAtTime,
} from '../dub-session';
import { setBgmGain, setBgmMuted, useBgmMix } from '../bgm-mix';
import { TimelineRuler } from './timeline-ruler';
import {
  FALLBACK_VIEWPORT_PX,
  MAX_PX_PER_SEC,
  clampPxPerSec,
  setTimelineResizeMode,
  setTimelineZoom,
  toggleTimelineTrack,
  useTimelineView,
  zoomAround,
} from './timeline-view';
import type { TimelineTrackId } from './timeline-view';
import { FILMSTRIP_HEIGHT, TrackBgm, TrackDubAudio, TrackVideo } from './track-media';
import { TrackSourceAudio } from './track-source-audio';
import { TrackSubtitles } from './track-subtitles';
import { useBgmTrack, useDubPeaks, useFilmstrip } from './use-timeline-media';
import type { ClipPeaks, Filmstrip, TimelineMedia } from './use-timeline-media';

const formatTime = (seconds: number) => formatTimestamp(seconds, { decimals: 1 });
/** Zoom used when jumping to a timing problem, so the box is big enough to grab. */
const JUMP_PX_PER_SEC = 80;
/** Length of a line added at the playhead with N or the + button. */
const NEW_SEGMENT_S = 2;
/** How far J steps back. */
const REWIND_S = 5;

const typingTarget = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));

type WorkspaceProps = Parameters<typeof WorkspaceBody>[0];
type MediaData = {
  filmstrip?: Filmstrip;
  dubClips?: Map<string, ClipPeaks>;
  bgm?: ClipPeaks;
};

/**
 * Dub timeline workspace: toolbar, time ruler (drag to scrub), one shared
 * horizontal scroll for every track, a playhead across all of them, and
 * zoom in pixels per second (Ctrl/⌘ + wheel zooms around the pointer).
 * With `media`, the Video, Dubbed audio and Music tracks load their data.
 */
export function TimelineWorkspace({
  media,
  ...props
}: Omit<WorkspaceProps, 'mediaData'> & { media?: TimelineMedia }) {
  return media ? (
    <WorkspaceWithMedia media={media} {...props} />
  ) : (
    <WorkspaceBody {...props} mediaData={{}} />
  );
}

function WorkspaceWithMedia({
  media,
  ...props
}: Omit<WorkspaceProps, 'mediaData'> & { media: TimelineMedia }) {
  const filmstrip = useFilmstrip(media, FILMSTRIP_HEIGHT);
  const dubClips = useDubPeaks(media);
  const bgm = useBgmTrack(media.jobId);
  return <WorkspaceBody {...props} mediaData={{ filmstrip, dubClips, bgm }} />;
}

function WorkspaceBody({
  segments,
  disabled,
  mediaDuration,
  onsets = [],
  onsetSource = null,
  peaks = [],
  playbackSource = 'dub-preview',
  previewingId,
  selectedId,
  onSelect,
  onEditText,
  onPreviewSegment,
  mediaData,
}: {
  mediaData: MediaData;
  segments: DubSegment[];
  disabled: boolean;
  mediaDuration?: number;
  onsets?: number[];
  /** Where the onsets came from; drift is only judged on separated vocals. */
  onsetSource?: string | null;
  peaks?: number[];
  playbackSource?: string;
  previewingId?: string | null;
  selectedId: string | null;
  onSelect: (id: string) => void;
  /** Open the text editor of a line the timeline just added. */
  onEditText?: (id: string) => void;
  onPreviewSegment?: (segment: DubSegment) => void;
}) {
  const { t } = useTranslation();
  const playback = usePlaybackClock(playbackSource);
  const view = useTimelineView();
  const mix = useBgmMix();
  const viewport = useRef<HTMLDivElement>(null);
  const [viewportWidth, setViewportWidth] = useState(FALLBACK_VIEWPORT_PX);
  const [scrollLeft, setScrollLeft] = useState(0);
  const [scrollRequest, setScrollRequest] = useState<{ left: number } | null>(null);
  const segmentRefs = useRef(new Map<string, HTMLDivElement>());
  const pendingFocus = useRef<string | null>(null);
  const [focusId, setFocusId] = useState<string | null>(selectedId || segments[0]?.id || null);
  const [editMode, setEditMode] = useState(false);
  const [groupIds, setGroupIds] = useState<ReadonlySet<string>>(() => new Set());

  const duration = Math.max(
    0.3,
    Number.isFinite(mediaDuration) ? Number(mediaDuration) : 0,
    playback.duration,
    ...segments.map((segment) => segment.end),
  );
  const fit = viewportWidth / duration;
  const pxPerSec = view.pxPerSec == null ? fit : clampPxPerSec(view.pxPerSec, fit);
  const viewStart = scrollLeft / pxPerSec;
  const viewEnd = (scrollLeft + viewportWidth) / pxPerSec;
  const hidden = new Set(view.hiddenTracks);

  const mediaEnd =
    Number.isFinite(mediaDuration) && Number(mediaDuration) > 0 ? Number(mediaDuration) : Infinity;
  const issues = useMemo(
    () => lintSegments(segments, { duration: mediaEnd }),
    [segments, mediaEnd],
  );
  const overlaps = useMemo(() => detectOverlaps(segments), [segments]);
  const warned = useMemo(
    () =>
      segments.filter((segment) =>
        (issues.get(segment.id) || []).some((issue) => issue.code !== 'overlap'),
      ),
    [issues, segments],
  );
  const drift = useMemo(
    () => (onsetSource === 'vocals' ? estimateTimingDrift(segments, onsets) : null),
    [onsetSource, onsets, segments],
  );
  const driftKey = drift ? `${drift.kind}:${drift.scale}:${drift.offset}` : null;
  const [dismissedDrift, setDismissedDrift] = useState<string | null>(null);
  const issueText = useCallback(
    (issue: TimingIssue) => {
      const seconds = issue.value;
      switch (issue.code) {
        case 'overlap':
          return t('segmentEditing.overlap');
        case 'out_of_range':
          return t('segmentEditing.lint_out_of_range');
        case 'too_short':
          return t('segmentEditing.lint_too_short', { seconds });
        case 'too_long':
          return t('segmentEditing.lint_too_long', { seconds });
        case 'cps_high':
          return t('segmentEditing.lint_cps_high', { cps: issue.value });
        case 'qc_offset':
          return t('segmentEditing.lint_qc_offset', { seconds });
      }
    },
    [t],
  );

  useEffect(() => {
    if (focusId && segments.some((segment) => segment.id === focusId)) return;
    setFocusId(selectedId || segments[0]?.id || null);
  }, [focusId, segments, selectedId]);

  useEffect(() => {
    const element = viewport.current;
    if (!element) return;
    const measure = () => setViewportWidth(element.clientWidth || FALLBACK_VIEWPORT_PX);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // Scroll after the content has re-laid out at the new zoom.
  useLayoutEffect(() => {
    const element = viewport.current;
    if (!scrollRequest || !element) return;
    element.scrollLeft = scrollRequest.left;
    setScrollLeft(element.scrollLeft || scrollRequest.left);
    setScrollRequest(null);
  }, [scrollRequest]);

  const zoomState = useRef({ pxPerSec, scrollLeft, fit, viewportWidth });
  zoomState.current = { pxPerSec, scrollLeft, fit, viewportWidth };

  const zoomBy = useCallback((factor: number, anchorX?: number) => {
    const current = zoomState.current;
    const next = zoomAround({
      pxPerSec: current.pxPerSec,
      scrollLeft: current.scrollLeft,
      anchorX: anchorX ?? current.viewportWidth / 2,
      factor,
      fit: current.fit,
    });
    setTimelineZoom(next.pxPerSec);
    setScrollRequest({ left: next.pxPerSec == null ? 0 : next.scrollLeft });
  }, []);

  useEffect(() => {
    const element = viewport.current;
    if (!element) return;
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      const bounds = element.getBoundingClientRect();
      zoomBy(Math.exp(-event.deltaY * 0.0015), event.clientX - bounds.left);
    };
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => element.removeEventListener('wheel', onWheel);
  }, [zoomBy]);

  /** Bring a segment into view (optionally at a new zoom), then focus it. */
  const reveal = useCallback(
    (id: string, zoomTo?: number) => {
      const segment = segments.find((item) => item.id === id);
      if (!segment) return;
      const current = zoomState.current;
      const scale =
        zoomTo != null
          ? clampPxPerSec(Math.max(current.pxPerSec, zoomTo), current.fit)
          : current.pxPerSec;
      if (zoomTo != null) setTimelineZoom(scale <= current.fit ? null : scale);
      const left = segment.start * scale;
      const right = segment.end * scale;
      const inView =
        zoomTo == null &&
        left >= current.scrollLeft &&
        right <= current.scrollLeft + current.viewportWidth;
      if (!inView)
        setScrollRequest({
          left: Math.max(0, (left + right) / 2 - current.viewportWidth / 2),
        });
    },
    [segments],
  );

  const selectAndFocus = useCallback(
    (id: string, zoomTo?: number, focus = true) => {
      setFocusId(id);
      onSelect(id);
      if (focus) pendingFocus.current = id;
      reveal(id, zoomTo);
    },
    [onSelect, reveal],
  );

  const seek = useCallback(
    (time: number) => requestPlaybackSeek(playbackSource, time),
    [playbackSource],
  );

  const createAt = (start: number, end: number) => {
    if (disabled) return;
    const id = addDubSegmentAt(start, end, mediaEnd);
    if (!id) return;
    // With a text editor to open, it takes focus instead of the box.
    selectAndFocus(id, undefined, !onEditText);
    onEditText?.(id);
  };
  const playheadSegment = () => {
    const time = playback.time;
    const selected = segments.find((segment) => segment.id === selectedId);
    if (selected && selected.start < time && time < selected.end) return selected;
    return segments.find((segment) => segment.start < time && time < segment.end);
  };
  const splitTarget = playheadSegment();
  const splitAtPlayhead = () => {
    if (disabled || !splitTarget) return;
    const id = splitDubSegmentAtTime(splitTarget.id, playback.time);
    if (id) selectAndFocus(id);
  };
  const selected = segments.find((segment) => segment.id === selectedId);
  // Lines deleted or replaced since they were picked drop out of the group.
  const group = useMemo(() => {
    if (!groupIds.size) return groupIds;
    const present = new Set(
      segments.filter((segment) => groupIds.has(segment.id)).map((segment) => segment.id),
    );
    return present.size === groupIds.size ? groupIds : present;
  }, [groupIds, segments]);
  const grouped = group.size > 1 ? segments.filter((segment) => group.has(segment.id)) : [];
  const lockTargets = grouped.length ? grouped : selected ? [selected] : [];
  const allLocked = lockTargets.length > 0 && lockTargets.every((segment) => segment.locked);

  const onShortcut = (event: React.KeyboardEvent<HTMLElement>) => {
    if (event.defaultPrevented || event.altKey || typingTarget(event.target)) return;
    const key = event.key.toLowerCase();
    const command = event.ctrlKey || event.metaKey;
    if (key === 'b' && !event.shiftKey) {
      event.preventDefault();
      splitAtPlayhead();
      return;
    }
    if (command || event.shiftKey) return;
    if (key === ' ' && !(event.target instanceof HTMLButtonElement)) {
      event.preventDefault();
      requestPlaybackToggle(playbackSource);
    } else if (key === 'j') {
      event.preventDefault();
      seek(Math.max(0, playback.time - REWIND_S));
    } else if (key === 'k') {
      event.preventDefault();
      requestPlaybackPause(playbackSource);
    } else if (key === 'l') {
      event.preventDefault();
      if (playback.paused !== false) requestPlaybackToggle(playbackSource);
    } else if (key === 'n') {
      event.preventDefault();
      createAt(playback.time, playback.time + NEW_SEGMENT_S);
    }
  };

  const lane = { duration, pxPerSec, viewStart, viewEnd };
  const tracks: Array<{
    id: TimelineTrackId;
    label: string;
    height: string;
    controls?: ReactNode;
    content: ReactNode;
  }> = [];
  if (mediaData.filmstrip)
    tracks.push({
      id: 'video',
      label: t('segmentEditing.track_video'),
      height: 'h-11',
      content: <TrackVideo filmstrip={mediaData.filmstrip} {...lane} />,
    });
  tracks.push({
    id: 'subtitles',
    label: t('segmentEditing.track_subtitles'),
    height: 'h-14',
    content: (
      <TrackSubtitles
        segments={segments}
        issues={issues}
        overlaps={overlaps}
        issueText={issueText}
        disabled={disabled}
        mediaEnd={mediaEnd}
        onsets={onsets}
        {...lane}
        playheadTime={playback.time}
        playbackSource={playbackSource}
        previewingId={previewingId}
        selectedId={selectedId}
        group={group}
        focusId={focusId}
        editMode={editMode}
        resizeMode={view.resizeMode}
        segmentRefs={segmentRefs}
        pendingFocus={pendingFocus}
        onEditModeChange={setEditMode}
        onFocusChange={setFocusId}
        onSelectAndFocus={selectAndFocus}
        onSelect={onSelect}
        onGroupChange={setGroupIds}
        onSeek={seek}
        onCreate={createAt}
        onPreviewSegment={onPreviewSegment}
      />
    ),
  });
  if (mediaData.dubClips?.size)
    tracks.push({
      id: 'dub',
      label: t('segmentEditing.track_dub'),
      height: 'h-10',
      content: <TrackDubAudio segments={segments} clips={mediaData.dubClips} {...lane} />,
    });
  tracks.push({
    id: 'source',
    label: t('segmentEditing.track_source'),
    height: 'h-12',
    content: (
      <TrackSourceAudio
        peaks={peaks}
        onsets={onsets}
        duration={duration}
        pxPerSec={pxPerSec}
        viewStart={viewStart}
        viewWidth={viewportWidth}
      />
    ),
  });
  if (mediaData.bgm)
    tracks.push({
      id: 'bgm',
      label: t('segmentEditing.track_music'),
      height: 'h-12',
      controls: (
        <span className="flex items-center gap-1">
          <button
            type="button"
            aria-pressed={mix.muted}
            aria-label={t(mix.muted ? 'segmentEditing.music_unmute' : 'segmentEditing.music_mute')}
            title={t(mix.muted ? 'segmentEditing.music_unmute' : 'segmentEditing.music_mute')}
            className="flex size-5 shrink-0 items-center justify-center rounded-sm hover:bg-muted"
            onClick={() => setBgmMuted(!mix.muted)}
          >
            <MorphIcon icon={mix.muted ? VolumeXShape : Volume2Shape} className="size-3" />
          </button>
          <input
            type="range"
            aria-label={t('segmentEditing.music_gain')}
            title={`${Math.round(mix.gain * 100)}%`}
            min={0}
            max={1}
            step={0.05}
            value={mix.gain}
            disabled={mix.muted}
            className="h-3 w-12 min-w-0 accent-primary"
            onChange={(event) => setBgmGain(Number(event.target.value))}
          />
        </span>
      ),
      content: <TrackBgm bgm={mediaData.bgm} gain={mix.gain} muted={mix.muted} {...lane} />,
    });

  return (
    <section
      aria-label={t('segmentEditing.timeline')}
      aria-keyshortcuts="Space J K L B N"
      className="rounded-(--card-radius) border border-border/60 bg-card/35 p-3"
      onKeyDown={onShortcut}
    >
      <div className="mb-2 flex flex-wrap items-center justify-end gap-1">
        <span className="mr-auto flex items-center gap-2 font-mono text-[11px] text-muted-foreground tabular-nums">
          {formatTime(Math.min(playback.time, duration))} / {formatTime(duration)}
          {grouped.length > 0 && (
            <span role="status" data-group-count={grouped.length} className="font-sans">
              {t('segmentEditing.group_count', { count: grouped.length })}
            </span>
          )}
        </span>
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={t('segmentEditing.split_playhead')}
          title={t('segmentEditing.split_playhead')}
          aria-keyshortcuts="B Control+B Meta+B"
          disabled={disabled || !splitTarget || Boolean(splitTarget.locked)}
          onClick={splitAtPlayhead}
        >
          <ScissorsIcon />
        </Button>
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={t('segmentEditing.add_segment')}
          title={t('segmentEditing.add_segment')}
          aria-keyshortcuts="N"
          disabled={disabled}
          onClick={() => createAt(playback.time, playback.time + NEW_SEGMENT_S)}
        >
          <PlusIcon />
        </Button>
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={t(allLocked ? 'segmentEditing.unlock' : 'segmentEditing.lock')}
          title={t(allLocked ? 'segmentEditing.unlock' : 'segmentEditing.lock')}
          aria-pressed={allLocked}
          disabled={disabled || !lockTargets.length}
          onClick={() =>
            setDubSegmentsLocked(new Set(lockTargets.map((segment) => segment.id)), !allLocked)
          }
        >
          {allLocked ? <LockIcon /> : <LockOpenIcon />}
        </Button>
        <Button
          size="icon-sm"
          variant={view.resizeMode === 'slot' ? 'secondary' : 'ghost'}
          aria-label={t('segmentEditing.resize_keep_speed')}
          title={t(
            view.resizeMode === 'slot'
              ? 'segmentEditing.resize_slot_hint'
              : 'segmentEditing.resize_speed_hint',
          )}
          aria-pressed={view.resizeMode === 'slot'}
          onClick={() => setTimelineResizeMode(view.resizeMode === 'slot' ? 'speed' : 'slot')}
        >
          <GaugeIcon />
        </Button>
        <span
          role="img"
          aria-label={`${t('segmentEditing.shortcuts')} ${t('segmentEditing.group_hint')}`}
          title={`${t('segmentEditing.shortcuts')}
${t('segmentEditing.group_hint')}`}
          className="flex size-7 items-center justify-center text-muted-foreground"
        >
          <KeyboardIcon className="size-4" />
        </span>
        <span aria-hidden="true" className="mx-1 h-4 w-px bg-border" />
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={t('trimmer.zoom_out')}
          disabled={view.pxPerSec == null}
          onClick={() => zoomBy(0.5)}
        >
          <ZoomOutIcon />
        </Button>
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={t('trimmer.zoom_in')}
          disabled={pxPerSec >= MAX_PX_PER_SEC}
          onClick={() => zoomBy(2)}
        >
          <ZoomInIcon />
        </Button>
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={t('trimmer.fit_all')}
          onClick={() => {
            setTimelineZoom(null);
            setScrollRequest({ left: 0 });
          }}
        >
          <MaximizeIcon />
        </Button>
      </div>
      {drift && driftKey !== dismissedDrift && (
        <div
          role="status"
          className="mb-2 flex flex-wrap items-center gap-2 rounded-lg border border-warning/40 bg-warning/10 px-2.5 py-1.5 text-xs text-warning"
        >
          <TriangleAlertIcon className="size-3.5 shrink-0" />
          <span className="min-w-0 flex-1">
            {drift.kind === 'scale'
              ? t('segmentEditing.drift_scale', {
                  percent: (Math.abs(drift.scale - 1) * 100).toFixed(1),
                })
              : drift.offset > 0
                ? t('segmentEditing.drift_early', { seconds: drift.offset.toFixed(1) })
                : t('segmentEditing.drift_late', { seconds: Math.abs(drift.offset).toFixed(1) })}
          </span>
          <Button
            size="xs"
            variant="outline"
            disabled={disabled}
            onClick={() => shiftScaleDubSegments(drift.scale, drift.offset, mediaEnd)}
          >
            {t('segmentEditing.drift_fix')}
          </Button>
          <Button size="xs" variant="ghost" onClick={() => setDismissedDrift(driftKey)}>
            {t('segmentEditing.drift_dismiss')}
          </Button>
        </div>
      )}
      <div className="flex overflow-hidden rounded-lg border border-border/50 bg-muted/20">
        <div className="flex w-24 shrink-0 flex-col border-r border-border/50 text-[11px] text-muted-foreground">
          <div className="h-6 border-b border-border/50" />
          {tracks.map((track) => (
            <div
              key={track.id}
              data-track-label={track.id}
              className={`flex flex-wrap content-center items-center gap-x-1 border-b border-border/40 px-1.5 ${hidden.has(track.id) ? 'h-6' : track.height}`}
            >
              <button
                type="button"
                aria-pressed={!hidden.has(track.id)}
                aria-label={t(
                  hidden.has(track.id) ? 'segmentEditing.track_show' : 'segmentEditing.track_hide',
                  { track: track.label },
                )}
                title={t(
                  hidden.has(track.id) ? 'segmentEditing.track_show' : 'segmentEditing.track_hide',
                  { track: track.label },
                )}
                className="flex size-5 shrink-0 items-center justify-center rounded-sm hover:bg-muted"
                onClick={() => toggleTimelineTrack(track.id)}
              >
                {hidden.has(track.id) ? (
                  <EyeOffIcon className="size-3" />
                ) : (
                  <EyeIcon className="size-3" />
                )}
              </button>
              <span className="min-w-0 flex-1 truncate">{track.label}</span>
              {track.controls && !hidden.has(track.id) && track.controls}
            </div>
          ))}
        </div>
        <div
          ref={viewport}
          data-timeline-viewport=""
          className="relative min-w-0 flex-1 overflow-x-auto overflow-y-hidden [scrollbar-width:thin]"
          onScroll={(event) => setScrollLeft(event.currentTarget.scrollLeft)}
        >
          <div className="relative" style={{ width: duration * pxPerSec }}>
            <TimelineRuler
              pxPerSec={pxPerSec}
              viewStart={viewStart}
              viewEnd={viewEnd}
              duration={duration}
              time={Math.min(playback.time, duration)}
              onSeek={seek}
            />
            {tracks.map((track) =>
              hidden.has(track.id) ? (
                <div key={track.id} className="h-6 border-b border-border/40" />
              ) : (
                <div key={track.id}>{track.content}</div>
              ),
            )}
            {playback.duration > 0 && (
              <span
                aria-hidden="true"
                data-timeline-playhead=""
                className="pointer-events-none absolute inset-y-0 z-[2] w-px bg-primary"
                style={{ left: Math.min(playback.time, duration) * pxPerSec }}
              />
            )}
          </div>
        </div>
      </div>
      <div className="mt-1 flex items-center justify-end gap-3 text-[11px]">
        {overlaps.size > 0 && (
          <button
            type="button"
            className="flex items-center gap-1 text-destructive text-left"
            onClick={() => selectAndFocus([...overlaps][0], JUMP_PX_PER_SEC * 2)}
          >
            <TriangleAlertIcon className="size-3" />
            {t('segmentEditing.overlap')}
          </button>
        )}
        {warned.length > 0 && (
          <button
            type="button"
            className="flex items-center gap-1 text-left text-warning"
            onClick={() => {
              const at = warned.findIndex((segment) => segment.id === focusId);
              selectAndFocus(warned[(at + 1) % warned.length].id, JUMP_PX_PER_SEC);
            }}
          >
            <TriangleAlertIcon className="size-3" />
            {t('segmentEditing.lint_next', { count: warned.length })}
          </button>
        )}
      </div>
    </section>
  );
}
