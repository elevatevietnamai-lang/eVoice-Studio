import { afterEach, expect, it } from 'vitest';
import {
  publishPlaybackClock,
  requestPlaybackPause,
  requestPlaybackToggle,
  resetPlaybackClock,
  usePlaybackSeek,
} from './playback-clock';
import { renderHook } from '@testing-library/react';

afterEach(() => resetPlaybackClock('t'));

const lastSeek = () => renderHook(() => usePlaybackSeek('t')).result.current;

it('toggles between play and pause from what the player reports', () => {
  publishPlaybackClock('t', 3, 10);
  requestPlaybackToggle('t');
  expect(lastSeek()).toMatchObject({ time: 3, play: true });
  publishPlaybackClock('t', 4, 10, false);
  requestPlaybackToggle('t');
  expect(lastSeek()).toMatchObject({ time: 4, pause: true });
  expect(lastSeek()?.play).toBeUndefined();
  publishPlaybackClock('t', 4, 10, true);
  requestPlaybackToggle('t');
  expect(lastSeek()).toMatchObject({ play: true });
});

it('pauses on request without moving the playhead', () => {
  publishPlaybackClock('t', 7.5, 10, false);
  requestPlaybackPause('t');
  expect(lastSeek()).toMatchObject({ time: 7.5, pause: true });
});
