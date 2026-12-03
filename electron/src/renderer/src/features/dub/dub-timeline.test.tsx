import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { DubTimeline } from './dub-timeline';
import { shiftScaleDubSegments } from './dub-session';
import { resetTimelineView } from './timeline/timeline-view';
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('./dub-session', () => ({
  deleteDubSegment: vi.fn(),
  moveResizeDubSegment: vi.fn(),
  shiftScaleDubSegments: vi.fn(),
}));
vi.mock('@/lib/audio/playback-clock', () => ({
  usePlaybackClock: () => ({ duration: 1980, time: 0 }),
  requestPlaybackRange: vi.fn(),
  requestPlaybackSeek: vi.fn(),
}));
beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
});
afterEach(() => {
  cleanup();
  resetTimelineView();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
it('keeps short segments proportional on long recordings and offers zoom', () => {
  render(
    <DubTimeline
      segments={[
        { id: 'a', start: 0, end: 1, text: 'a', text_original: 'a' },
        { id: 'b', start: 2, end: 3, text: 'b', text_original: 'b' },
      ]}
      disabled={false}
      mediaDuration={1980}
      selectedId={null}
      onSelect={vi.fn()}
    />,
  );
  // Fit mode: the 1000 px fallback viewport holds all 1980 s.
  const options = screen.getAllByRole('option');
  expect(parseFloat(options[0].style.width)).toBeCloseTo(1000 / 1980, 4);
  expect(parseFloat(options[0].style.width)).toBeLessThan(parseFloat(options[1].style.left));
  fireEvent.click(screen.getByRole('button', { name: 'trimmer.zoom_in' }));
  expect(parseFloat(screen.getByRole('listbox').style.width)).toBeCloseTo(2000, 3);
  fireEvent.click(screen.getByRole('button', { name: 'trimmer.fit_all' }));
  expect(parseFloat(screen.getByRole('listbox').style.width)).toBeCloseTo(1000, 3);
});

it('marks timing problems and steps through them', () => {
  const onSelect = vi.fn();
  render(
    <DubTimeline
      segments={[
        { id: 'a', start: 0, end: 0.4, text: 'a', text_original: 'a' },
        { id: 'b', start: 2, end: 4, text: 'b', text_original: 'b' },
      ]}
      disabled={false}
      mediaDuration={10}
      selectedId={null}
      onSelect={onSelect}
    />,
  );
  const [short, fine] = screen.getAllByRole('option');
  expect(short.dataset.timingIssue).toBe('warn');
  expect(short.title).toBe('segmentEditing.lint_too_short');
  expect(fine.dataset.timingIssue).toBeUndefined();
  fireEvent.click(screen.getByRole('button', { name: 'segmentEditing.lint_next' }));
  expect(onSelect).toHaveBeenCalledWith('a');
});

it('offers to re-time a track that sits off the speech, only on separated vocals', () => {
  const onsets = [1, 4.3, 8.4, 11.6, 17.3, 20.2, 24, 30.1, 32.7, 37.1, 40.4];
  const segments = onsets.map((onset, i) => ({
    id: String(i),
    start: onset + 2,
    end: onset + 3.5,
    text: 'x',
    text_original: 'x',
  }));
  const props = {
    segments,
    disabled: false,
    mediaDuration: 60,
    onsets,
    selectedId: null,
    onSelect: vi.fn(),
  };
  const { rerender } = render(<DubTimeline {...props} onsetSource="mix" />);
  expect(screen.queryByRole('status')).toBeNull();
  rerender(<DubTimeline {...props} onsetSource="vocals" />);
  expect(screen.getByRole('status').textContent).toContain('segmentEditing.drift_late');
  fireEvent.click(screen.getByRole('button', { name: 'segmentEditing.drift_fix' }));
  expect(shiftScaleDubSegments).toHaveBeenCalledWith(1, -2, 60);
  fireEvent.click(screen.getByRole('button', { name: 'segmentEditing.drift_dismiss' }));
  expect(screen.queryByRole('status')).toBeNull();
});
