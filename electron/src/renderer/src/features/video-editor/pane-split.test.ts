import { describe, expect, it } from 'vitest';
import { clampSplit, fitInside } from './pane-split';

describe('editor panes', () => {
  it('keeps both panes usable when the timeline is resized', () => {
    expect(clampSplit(300, 800, 160, 240)).toBe(300);
    expect(clampSplit(50, 800, 160, 240)).toBe(160);
    expect(clampSplit(700, 800, 160, 240)).toBe(560);
  });

  it('fills the player area for every format', () => {
    // A tall frame in a wide box is as tall as the box.
    expect(fitInside(900, 480, 1080, 1920)).toEqual({ width: 270, height: 480 });
    expect(fitInside(900, 480, 1080, 1080)).toEqual({ width: 480, height: 480 });
    // A wide frame in a narrow box is as wide as the box.
    expect(fitInside(600, 480, 1920, 1080)).toEqual({ width: 600, height: 337 });
    expect(fitInside(0, 480, 1920, 1080)).toEqual({ width: 0, height: 0 });
  });
});
