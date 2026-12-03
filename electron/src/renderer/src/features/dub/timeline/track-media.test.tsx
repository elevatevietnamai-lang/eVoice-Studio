import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { apiJson } from '@/lib/api/client';
import type { DubSegment } from '../dub-session';
import { bgmMix, exportBgmGain } from '../bgm-mix';
import { TrackBgm, TrackDubAudio, TrackVideo } from './track-media';
import { TimelineWorkspace } from './timeline-workspace';
import { resetTimelineView } from './timeline-view';

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('@/lib/api/client', () => ({
  apiJson: vi.fn(),
  apiPath: (path: string) => `http://backend${path}`,
}));
vi.mock('../dub-session', () => ({}));
vi.mock('@/lib/audio/playback-clock', () => ({
  usePlaybackClock: () => ({ duration: 0, time: 0 }),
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
  bgmMix.setState(() => ({ gain: 0.35, muted: false, revision: {} }));
  vi.clearAllMocks();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const segment = (id: string, start: number, fit?: DubSegment['fit_status']): DubSegment => ({
  id,
  start,
  end: start + 2,
  text: id,
  text_original: id,
  fit_status: fit,
});
const lane = { duration: 60, pxPerSec: 10, viewStart: 0, viewEnd: 100 };

it('draws each rendered line at its start, as long as its audio, coloured by fit', () => {
  const clips = new Map([
    ['a', { duration: 1.5, peaks: [0.2, 0.9] }],
    ['b', { duration: 3, peaks: [0.5] }],
    ['c', { duration: 2, peaks: [0.5] }],
  ]);
  render(
    <TrackDubAudio
      segments={[
        segment('a', 1, { status: 'fits' }),
        segment('b', 5, { status: 'overflows', overflow_s: 1 }),
        segment('c', 9),
        segment('d', 13, { status: 'fits' }),
      ]}
      clips={clips}
      {...lane}
    />,
  );
  const shown = document.querySelectorAll<HTMLElement>('[data-dub-clip]');
  expect([...shown].map((clip) => [clip.dataset.dubClip, clip.dataset.fit])).toEqual([
    ['a', 'fits'],
    ['b', 'overflows'],
    ['c', 'stale'],
  ]);
  expect(shown[1].style.left).toBe('50px');
  expect(shown[1].style.width).toBe('30px');
  expect(shown[1].title).toBe('segmentEditing.dub_clip_overflows');
});

it('shows filmstrip frames without overlap, skipping frames when zoomed out', () => {
  const filmstrip = {
    interval: 1,
    count: 60,
    columns: 20,
    rows: 3,
    tile_width: 80,
    tile_height: 40,
    height: 40,
    version: '1',
    src: 'http://backend/sprite.jpg',
  };
  const { rerender } = render(<TrackVideo filmstrip={filmstrip} {...lane} />);
  // 80 px frames on 10 px slots: every 8th frame.
  let frames = [...document.querySelectorAll<HTMLElement>('[data-film-frame]')];
  expect(frames.map((frame) => Number(frame.dataset.filmFrame))).toEqual([
    0, 8, 16, 24, 32, 40, 48, 56,
  ]);
  expect(frames[1].style.backgroundPosition).toBe('-640px 0px');
  rerender(
    <TrackVideo filmstrip={filmstrip} {...lane} pxPerSec={100} viewStart={20} viewEnd={30} />,
  );
  frames = [...document.querySelectorAll<HTMLElement>('[data-film-frame]')];
  expect(frames[0].dataset.filmFrame).toBe('20');
  expect(frames).toHaveLength(11);
  expect(frames[1].style.backgroundPosition).toBe('-80px -40px');
});

it('draws the music track flat and grey while muted', () => {
  const bgm = { duration: 30, peaks: Array.from({ length: 30 }, () => 0.5) };
  const { rerender } = render(<TrackBgm bgm={bgm} gain={0.35} muted={false} {...lane} />);
  const clip = screen.getByRole('img');
  expect(clip.style.width).toBe('300px');
  expect(clip.dataset.muted).toBeUndefined();
  rerender(<TrackBgm bgm={bgm} gain={0.35} muted {...lane} />);
  expect(screen.getByRole('img').dataset.muted).toBe('');
  expect(exportBgmGain({ gain: 0.35, muted: true })).toBe(0);
  expect(exportBgmGain({ gain: 0.6, muted: false })).toBe(0.6);
});

it('loads the media tracks for a job and mutes the music from the track header', async () => {
  vi.mocked(apiJson).mockImplementation(async (path: string) => {
    if (path.startsWith('/dub/filmstrip/'))
      return {
        interval: 1,
        count: 10,
        columns: 10,
        rows: 1,
        tile_width: 71,
        tile_height: 40,
        height: 40,
        version: '42',
      };
    if (path.startsWith('/dub/peaks/job1?track=dub'))
      return { segments: [{ id: 'a', duration: 1.2, peaks: [0.3] }] };
    if (path.startsWith('/dub/bgm/state/')) return { has_track: true, revision: 1 };
    if (path.startsWith('/dub/peaks/job1?track=bgm')) return { duration: 10, peaks: [0.4] };
    throw new Error(`unexpected ${path}`);
  });
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <TimelineWorkspace
        media={{ jobId: 'job1', video: true, lang: 'vi', revision: 'r1' }}
        segments={[segment('a', 1, { status: 'fits' })]}
        disabled={false}
        mediaDuration={10}
        selectedId={null}
        onSelect={vi.fn()}
      />
    </QueryClientProvider>,
  );
  await waitFor(() =>
    expect(
      [...document.querySelectorAll<HTMLElement>('[data-track-label]')].map(
        (row) => row.dataset.trackLabel,
      ),
    ).toEqual(['video', 'subtitles', 'dub', 'source', 'bgm']),
  );
  expect(apiJson).toHaveBeenCalledWith('/dub/peaks/job1?track=dub&lang=vi', expect.anything());
  const frame = document.querySelector<HTMLElement>('[data-film-frame]')!;
  expect(frame.style.backgroundImage).toContain(
    'http://backend/dub/filmstrip/job1/sprite.jpg?h=40&v=42',
  );
  fireEvent.click(screen.getByRole('button', { name: 'segmentEditing.music_mute' }));
  expect(bgmMix.state.muted).toBe(true);
  expect(screen.getByRole('slider', { name: 'segmentEditing.music_gain' })).toHaveProperty(
    'disabled',
    true,
  );
});

it('keeps the plain workspace when there is no job yet', () => {
  render(
    <TimelineWorkspace
      segments={[segment('a', 1)]}
      disabled={false}
      mediaDuration={10}
      selectedId={null}
      onSelect={vi.fn()}
    />,
  );
  expect(
    [...document.querySelectorAll<HTMLElement>('[data-track-label]')].map(
      (row) => row.dataset.trackLabel,
    ),
  ).toEqual(['subtitles', 'source']);
  expect(apiJson).not.toHaveBeenCalled();
});
