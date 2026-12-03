export const MIN_SEG_DUR: number;
export const MAX_OVERLAP: number;
export const SNAP_PX: number;

export interface TimelineSegment {
  id: string | number;
  start: number;
  end: number;
  speed?: number;
  original_duration?: number;
}

export function clampSegmentEdit(
  segments: TimelineSegment[],
  index: number,
  mode: 'start' | 'end' | 'move',
  proposed: { start: number; end: number },
  options?: { allowOverlap?: boolean; duration?: number },
): { start: number; end: number };
export function commitMoveResize<T extends TimelineSegment>(
  segment: T,
  timing: { start: number; end: number },
): T;
export function visibleSegmentRange(
  segments: TimelineSegment[],
  viewStart: number,
  viewEnd: number,
  bufferS?: number,
): [number, number];
export function detectOverlaps(segments: TimelineSegment[], epsilon?: number): Set<string>;
export function snapCandidates(options: {
  onsets?: number[];
  prevEnd?: number;
  nextStart?: number;
  playhead?: number;
  pxPerSec: number;
  t: number;
}): number[];
export function snapTime(
  time: number,
  candidates: number[],
  thresholdSeconds: number,
): { time: number; candidate: number | null };
export function nearestOnset(time: number, onsets: number[]): number | null;

export const LINT_MIN_DUR: number;
export const LINT_MAX_DUR: number;
export const LINT_MAX_CPS: number;
export const LINT_MAX_CPS_NO_SPACE: number;
export const LINT_QC_OFFSET: number;
export const DRIFT_OFFSET_MIN: number;
export const DRIFT_SCALE_TOL: number;

export type TimingIssueCode =
  | 'overlap'
  | 'out_of_range'
  | 'too_short'
  | 'too_long'
  | 'cps_high'
  | 'qc_offset';
export interface TimingIssue {
  code: TimingIssueCode;
  severity: 'error' | 'warn';
  value?: number;
}
export interface TimingDrift {
  kind: 'offset' | 'scale';
  scale: number;
  offset: number;
  matched: number;
}
export function readingSpeed(text: string, seconds: number): { cps: number; limit: number };
export function lintSegments(
  segments: Array<TimelineSegment & { text?: string; qc_measured_start?: number }>,
  options?: { duration?: number },
): Map<string, TimingIssue[]>;
export function estimateTimingDrift(
  segments: TimelineSegment[],
  onsets: number[],
): TimingDrift | null;
