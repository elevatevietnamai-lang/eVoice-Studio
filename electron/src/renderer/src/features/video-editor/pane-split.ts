/**
 * The editor's splits: how tall the timeline is and how wide the properties
 * panel is. Dragging a bar (or the arrow keys on it) sets the size of the
 * pane after it, remembered on this computer; a double click goes back to
 * the default.
 */
import { useLayoutEffect, useRef, useState, type HTMLAttributes } from 'react';

/** Keeps the lower pane at least `minimum` tall and the upper one at least `reserve`. */
export function clampSplit(value: number, total: number, minimum: number, reserve: number): number {
  return Math.round(Math.max(minimum, Math.min(value, total - reserve)));
}

function readStored(key: string): number | null {
  try {
    const value = Number(localStorage.getItem(key));
    return Number.isFinite(value) && value > 0 ? value : null;
  } catch {
    return null;
  }
}

function writeStored(key: string, value: number | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, String(Math.round(value)));
  } catch {
    // The layout still works for this session.
  }
}

export function useSplit({
  axis,
  storageKey,
  fraction,
  minimum,
  maximum = Infinity,
  reserve,
}: {
  /** 'y': the pane below the bar; 'x': the pane right of it. */
  axis: 'x' | 'y';
  storageKey: string;
  /** The pane's default share of the host. */
  fraction: number;
  minimum: number;
  maximum?: number;
  /** Room always left for the pane before the bar. */
  reserve: number;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [total, setTotal] = useState(0);
  const [preferred, setPreferred] = useState<number | null>(() => readStored(storageKey));
  const [resizing, setResizing] = useState(false);
  const drag = useRef<{ at: number; size: number } | null>(null);
  const along = (event: { clientX: number; clientY: number }) => (axis === 'x' ? event.clientX : event.clientY);
  useLayoutEffect(() => {
    const element = host.current;
    if (!element) return;
    const measure = () => setTotal(axis === 'x' ? element.clientWidth : element.clientHeight);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [axis]);
  const fit = (value: number) => clampSplit(Math.min(value, maximum), total, minimum, reserve);
  const size = total ? fit(preferred ?? total * fraction) : (preferred ?? minimum);
  const set = (value: number | null) => {
    const next = value === null || !total ? value : fit(value);
    setPreferred(next);
    writeStored(storageKey, next);
  };
  const stop = () => {
    drag.current = null;
    setResizing(false);
  };
  const separatorProps: HTMLAttributes<HTMLDivElement> = {
    role: 'separator',
    tabIndex: 0,
    // A bar between panes side by side stands upright.
    'aria-orientation': axis === 'x' ? 'vertical' : 'horizontal',
    'aria-valuemin': minimum,
    'aria-valuemax': Math.max(minimum, Math.min(maximum, total - reserve)),
    'aria-valuenow': size,
    onPointerDown: (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      drag.current = { at: along(event), size };
      setResizing(true);
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    // The pane after the bar grows as the bar moves up or left.
    onPointerMove: (event) => {
      if (drag.current) set(drag.current.size - (along(event) - drag.current.at));
    },
    onPointerUp: (event) => {
      stop();
      if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    },
    onPointerCancel: stop,
    onLostPointerCapture: stop,
    onDoubleClick: () => set(null),
    onKeyDown: (event) => {
      const grow = axis === 'x' ? 'ArrowLeft' : 'ArrowUp';
      const shrink = axis === 'x' ? 'ArrowRight' : 'ArrowDown';
      if (event.key !== grow && event.key !== shrink) return;
      event.preventDefault();
      set(size + (event.key === grow ? 20 : -20));
    },
  };
  return { host, size, resizing, separatorProps };
}

/** The largest size with the frame's aspect that fits inside the box (the player's contain fit). */
export function fitInside(boxWidth: number, boxHeight: number, width: number, height: number): { width: number; height: number } {
  if (boxWidth <= 0 || boxHeight <= 0 || width <= 0 || height <= 0) return { width: 0, height: 0 };
  const scale = Math.min(boxWidth / width, boxHeight / height);
  return { width: Math.floor(width * scale), height: Math.floor(height * scale) };
}
