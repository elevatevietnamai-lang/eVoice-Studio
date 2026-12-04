import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { detailsShownOpen, installDetailsMotion, setDetailsOpen } from './details-motion';

type FakeAnimation = { onfinish: (() => void) | null; oncancel: (() => void) | null; cancel: () => void };

let cleanup: () => void;
let animations: FakeAnimation[];

function card(extra = '') {
  document.body.innerHTML = `<details ${extra}><summary>Title <button type="button">Edit</button></summary><p>Body</p></details>`;
  const details = document.querySelector('details')!;
  details.animate = vi.fn(() => {
    const animation: FakeAnimation = { onfinish: null, oncancel: null, cancel: vi.fn() };
    animations.push(animation);
    return animation as unknown as Animation;
  });
  return details;
}

beforeEach(() => {
  animations = [];
  cleanup = installDetailsMotion();
});
afterEach(() => cleanup());

it('opens at once and animates the height', () => {
  const details = card();
  details.querySelector('summary')!.click();
  expect(details.open).toBe(true);
  expect(details.animate).toHaveBeenCalledTimes(1);
});

it('stays open until the closing animation finishes, then closes', () => {
  const details = card('open');
  details.querySelector('summary')!.click();
  expect(details.open).toBe(true);
  expect(details.dataset.closing).toBe('true');
  animations[0].onfinish?.();
  expect(details.open).toBe(false);
});

it('reverses when clicked while closing', () => {
  const details = card('open');
  const summary = details.querySelector('summary')!;
  summary.click();
  summary.click();
  expect(animations[0].cancel).toHaveBeenCalled();
  animations[0].onfinish?.();
  expect(details.open).toBe(true);
});

it('leaves a control inside the summary alone', () => {
  const details = card();
  details.querySelector('button')!.click();
  expect(details.animate).not.toHaveBeenCalled();
});

it('honours data-motion="none"', () => {
  const details = card('data-motion="none"');
  const event = new MouseEvent('click', { bubbles: true, cancelable: true });
  details.querySelector('summary')!.dispatchEvent(event);
  expect(event.defaultPrevented).toBe(false);
  expect(details.animate).not.toHaveBeenCalled();
});

it('closes to the measured closed height, so a card whose summary has a margin does not jump back', () => {
  // A `space-y-3` card: the summary keeps a 12 px bottom margin when closed, which a sum of
  // summary height, padding and border misses (the card shrank past 53 px, then snapped back).
  const details = card('open class="space-y-3"');
  details.getBoundingClientRect = () => ({ height: details.open ? 277 : 53 }) as DOMRect;
  details.querySelector('summary')!.click();
  const keyframes = vi.mocked(details.animate).mock.calls[0][0] as Keyframe[];
  expect(keyframes).toEqual([{ height: '277px' }, { height: '53px' }]);
  expect(details.open).toBe(true);
});

function withBody(details: HTMLDetailsElement) {
  const body = details.querySelector('p')!;
  body.animate = vi.fn(() => ({ onfinish: null, oncancel: null, cancel: vi.fn() }) as unknown as Animation);
  return body;
}

it('fades the body in with the height and out with it', () => {
  const details = card();
  const body = withBody(details);
  const summary = details.querySelector('summary')!;
  summary.click();
  expect(vi.mocked(body.animate).mock.calls[0][0]).toEqual([{ opacity: 0 }, { opacity: 1 }]);
  animations[0].onfinish?.();
  summary.click();
  expect(vi.mocked(body.animate).mock.calls[1][0]).toEqual([{ opacity: 1 }, { opacity: 0 }]);
});

/**
 * While a card closes it keeps `open` until the height reaches the summary. Everything keyed on
 * `open` (chevron, title colour) used to turn back only then, 220 ms after the body; the
 * `data-closing` flag lets the `open:` variant treat it as closed from the first frame.
 */
it('reads as closed from the first frame of the closing animation', () => {
  const details = card('open');
  details.querySelector('summary')!.click();
  expect(details.dataset.closing).toBe('true');
  expect(detailsShownOpen(details)).toBe(false);
});

/**
 * The old open curve (0.22, 1, 0.36, 1) started 4.5x faster than its average: half the height
 * arrived in the first 40 ms, which read as a jerk. Neither end of the curve may start steeper
 * than the average speed.
 */
it('eases in and out instead of jumping at the start', () => {
  const details = card();
  const summary = details.querySelector('summary')!;
  summary.click();
  animations[0].onfinish?.();
  summary.click();
  for (const [, options] of vi.mocked(details.animate).mock.calls) {
    const [x1, y1, x2, y2] = String((options as KeyframeAnimationOptions).easing)
      .match(/[\d.]+/g)!
      .map(Number);
    expect(y1 / x1).toBeLessThanOrEqual(1);
    expect((1 - y2) / (1 - x2)).toBeLessThanOrEqual(1);
  }
});

/** A body that mounts after the toggle event (lazy sections) must be inside the target height. */
it('opens to auto height where the browser can interpolate it', () => {
  const supports = vi.fn(() => true);
  vi.stubGlobal('CSS', { supports });
  const details = card();
  details.querySelector('summary')!.click();
  const keyframes = vi.mocked(details.animate).mock.calls[0][0] as Keyframe[];
  expect(keyframes.at(-1)).toEqual({ height: 'auto' });
  vi.unstubAllGlobals();
});

it('opens and closes from code with the same animation, and only when the state differs', () => {
  const details = card();
  setDetailsOpen(details, false);
  expect(details.animate).not.toHaveBeenCalled();
  setDetailsOpen(details, true);
  expect(details.open).toBe(true);
  expect(details.animate).toHaveBeenCalledTimes(1);
  animations[0].onfinish?.();
  setDetailsOpen(details, false);
  expect(details.dataset.closing).toBe('true');
  expect(details.animate).toHaveBeenCalledTimes(2);
});

it('toggles at once under reduced motion', () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  const details = card();
  details.querySelector('summary')!.click();
  expect(details.open).toBe(true);
  expect(details.animate).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});
