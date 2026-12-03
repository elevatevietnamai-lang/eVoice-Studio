import { useLayoutEffect, useRef } from 'react';

/**
 * Expanding cards (every `<details>`) open and close in one continuous movement: height on the
 * card, opacity on its body, 280 ms in, 240 ms out, a symmetric ease-in-out so no frame jumps
 * (the old expo-out curve covered half the distance in the first 40 ms, which read as a jerk).
 * The CSS-only version (`::details-content` with `interpolate-size`) closed in two steps, height
 * then a late content-visibility switch.
 *
 * One delegated listener on the document handles every card, so call sites need nothing and React
 * keeps owning the DOM: only the element's own `open` attribute and temporary inline animations.
 * While a card closes it keeps `open` but carries `data-closing="true"`; the `open:` and
 * `group-open:` variants (globals.css) treat that as closed, so the chevron and title turn back
 * with the body. Clicking mid-way reverses from the current height. Reduced motion toggles at
 * once. A card can opt out with `data-motion="none"`; a click on a control inside the summary is
 * left alone. A card opened or closed from code goes through `setDetailsOpen` / `useDetailsOpen`.
 */
export const DETAILS_OPEN_MS = 280;
export const DETAILS_CLOSE_MS = 240;
const EASE = 'cubic-bezier(0.4, 0, 0.2, 1)';

const running = new WeakMap<HTMLDetailsElement, Animation[]>();

function reducedMotion() {
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function autoHeight() {
  return typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('interpolate-size', 'allow-keywords');
}

/** The card's body: every element child except its own summary. */
function body(details: HTMLDetailsElement) {
  return [...details.children].filter(
    (child): child is HTMLElement =>
      child instanceof HTMLElement && child.tagName !== 'SUMMARY' && typeof child.animate === 'function',
  );
}

/**
 * Height of the card with only its summary showing, measured rather than summed: margins on the
 * summary (a `space-y-*` card), gaps and open-only summary styles all change it. Closing and
 * reopening in the same task lays out twice but never paints the closed state.
 */
function closedHeight(details: HTMLDetailsElement) {
  details.open = false;
  const height = details.getBoundingClientRect().height;
  details.open = true;
  return height;
}

function stop(details: HTMLDetailsElement) {
  for (const animation of running.get(details) ?? []) animation.cancel();
  running.delete(details);
}

/** True while the card is open and not on its way closed. */
export function detailsShownOpen(details: HTMLDetailsElement) {
  return details.open && details.dataset.closing !== 'true';
}

export function toggleDetails(details: HTMLDetailsElement) {
  const opening = !detailsShownOpen(details);
  const reversing = details.dataset.closing === 'true';
  if (typeof details.animate !== 'function' || reducedMotion()) {
    stop(details);
    details.dataset.closing = 'false';
    details.style.overflow = '';
    details.open = opening;
    return;
  }
  const from = details.getBoundingClientRect().height;
  const fromOpacity = body(details).map((el) => Number(getComputedStyle(el).opacity) || 0);
  stop(details);
  details.style.overflow = 'hidden';
  const animations: Animation[] = [];
  if (opening) {
    details.dataset.closing = 'false';
    details.open = true;
    // Ends on `auto` (interpolable through `interpolate-size` on :root), so a body that mounts
    // or loads after the toggle event is part of the target instead of snapping in at the end.
    const to = autoHeight() ? 'auto' : `${details.getBoundingClientRect().height}px`;
    animations.push(
      details.animate([{ height: `${from}px` }, { height: to }], {
        duration: DETAILS_OPEN_MS,
        easing: EASE,
      }),
    );
    body(details).forEach((el, index) => {
      animations.push(
        el.animate([{ opacity: reversing ? (fromOpacity[index] ?? 0) : 0 }, { opacity: 1 }], {
          duration: DETAILS_OPEN_MS,
          easing: 'ease-out',
        }),
      );
    });
    const [height] = animations;
    height.onfinish = height.oncancel = () => {
      if (running.get(details)?.[0] !== height) return;
      running.delete(details);
      details.style.overflow = '';
    };
  } else {
    details.dataset.closing = 'true';
    animations.push(
      details.animate([{ height: `${from}px` }, { height: `${closedHeight(details)}px` }], {
        duration: DETAILS_CLOSE_MS,
        easing: EASE,
        fill: 'forwards',
      }),
    );
    body(details).forEach((el, index) => {
      animations.push(
        el.animate([{ opacity: fromOpacity[index] ?? 1 }, { opacity: 0 }], {
          duration: DETAILS_CLOSE_MS * 0.6,
          easing: 'ease-in',
          fill: 'forwards',
        }),
      );
    });
    const [height] = animations;
    height.onfinish = () => {
      if (running.get(details)?.[0] !== height) return;
      details.open = false;
      details.dataset.closing = 'false';
      stop(details);
      details.style.overflow = '';
    };
  }
  running.set(details, animations);
}

/**
 * Opens or closes a card from code with the same movement as a click. Assigning `open` (or a
 * React `open` prop) instead snaps it.
 */
export function setDetailsOpen(details: HTMLDetailsElement, open: boolean) {
  if (detailsShownOpen(details) !== open) toggleDetails(details);
}

/**
 * Ref for a `<details>` whose open state lives in React (an accordion, a saved state). Pass the
 * state here instead of an `open` prop: the first render opens it at once, later changes animate.
 * Sync clicks back with `onToggle`.
 */
export function useDetailsOpen(open: boolean) {
  const ref = useRef<HTMLDetailsElement>(null);
  const mounted = useRef(false);
  useLayoutEffect(() => {
    const details = ref.current;
    if (!details) return;
    if (!mounted.current) {
      mounted.current = true;
      details.open = open;
      return;
    }
    setDetailsOpen(details, open);
  }, [open]);
  return ref;
}

/** Installs the delegated handler once; returns a cleanup for tests. */
export function installDetailsMotion(root: Document = document) {
  const onClick = (event: MouseEvent) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const target = event.target as Element | null;
    const summary = target?.closest('summary');
    const details = summary?.parentElement;
    if (!summary || !(details instanceof HTMLDetailsElement) || details.dataset.motion === 'none') return;
    if (summary !== details.querySelector(':scope > summary')) return;
    // A button, link or field inside the summary does its own thing.
    const control = target?.closest('a, button, input, select, textarea, label');
    if (control && summary.contains(control) && control !== summary) return;
    event.preventDefault();
    toggleDetails(details);
  };
  root.addEventListener('click', onClick);
  return () => root.removeEventListener('click', onClick);
}
