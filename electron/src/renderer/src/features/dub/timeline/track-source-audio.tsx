import { useEffect, useRef } from 'react';

/**
 * Source-audio lane: waveform peaks plus speech-onset ticks. The canvas is
 * the size of the viewport and pinned to the scroll position, so a one-hour
 * job zoomed to hundreds of px per second never asks for a canvas wider
 * than the browser allows; it redraws the visible window on scroll.
 */
export function TrackSourceAudio({
  peaks,
  onsets,
  duration,
  pxPerSec,
  viewStart,
  viewWidth,
}: {
  peaks: number[];
  onsets: number[];
  duration: number;
  pxPerSec: number;
  viewStart: number;
  viewWidth: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const host = hostRef.current;
    if (!canvas || !host) return;
    let frame = 0;
    const draw = () => {
      frame = 0;
      const width = Math.max(1, viewWidth);
      const height = host.clientHeight || 48;
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.max(1, Math.round(width * dpr));
      canvas.height = Math.max(1, Math.round(height * dpr));
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      const context = canvas.getContext('2d');
      if (!context) return;
      context.clearRect(0, 0, canvas.width, canvas.height);
      const color = getComputedStyle(canvas).color;
      const scale = pxPerSec * dpr;
      const viewEnd = viewStart + width / pxPerSec;
      if (peaks.length && duration > 0) {
        const middle = canvas.height / 2;
        const perPeak = duration / peaks.length;
        const first = Math.max(0, Math.floor(viewStart / perPeak));
        const last = Math.min(peaks.length, Math.ceil(viewEnd / perPeak) + 1);
        const barWidth = Math.max(1, perPeak * scale * 0.65);
        context.fillStyle = color;
        // The canvas draws in the muted text colour; dim it here, not with a class opacity.
        context.globalAlpha = 0.13;
        for (let index = first; index < last; index += 1) {
          const amplitude = Math.min(1, Math.max(0.02, peaks[index])) * canvas.height * 0.42;
          context.fillRect(
            (index * perPeak - viewStart) * scale,
            middle - amplitude,
            barWidth,
            amplitude * 2,
          );
        }
        context.globalAlpha = 1;
      }
      context.strokeStyle = color;
      context.globalAlpha = 0.45;
      context.lineWidth = dpr;
      context.beginPath();
      for (const onset of onsets) {
        if (onset < viewStart || onset > viewEnd || onset > duration) continue;
        const x = Math.round((onset - viewStart) * scale) + 0.5;
        context.moveTo(x, canvas.height * 0.62);
        context.lineTo(x, canvas.height);
      }
      context.stroke();
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(draw);
    };
    draw();
    const themeObserver = new MutationObserver(schedule);
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'data-theme', 'style'],
    });
    return () => {
      themeObserver.disconnect();
      if (frame) cancelAnimationFrame(frame);
    };
  }, [duration, onsets, peaks, pxPerSec, viewStart, viewWidth]);

  return (
    <div
      ref={hostRef}
      data-timeline-track="source"
      className="relative h-12 overflow-hidden border-b border-border/40"
      style={{ width: duration * pxPerSec }}
    >
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="pointer-events-none absolute top-0 text-muted-foreground"
        style={{ left: viewStart * pxPerSec }}
      />
    </div>
  );
}
