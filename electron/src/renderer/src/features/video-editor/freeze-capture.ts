/**
 * The source frame of a video clip as a PNG file, for Freeze frame. Read from
 * the clip's own file (not the preview canvas), so the still is full size and
 * has none of the titles or overlays drawn above the clip.
 */
import type { EditorMedia } from './project';
import { mediaFile } from './engine';

export async function captureVideoFrame(media: EditorMedia, sourceSeconds: number): Promise<File> {
  const file = await mediaFile(media);
  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.muted = true;
  video.preload = 'auto';
  video.playsInline = true;
  try {
    await new Promise<void>((resolve, reject) => {
      video.onloadeddata = () => resolve();
      video.onerror = () => reject(new Error(`${media.name}: cannot be read`));
      video.src = url;
    });
    // Seeking to the very end shows no frame in some decoders; stay just inside.
    const target = Math.max(0, Math.min(sourceSeconds, (video.duration || sourceSeconds) - 0.04));
    if (Math.abs(video.currentTime - target) > 1e-3)
      await new Promise<void>((resolve, reject) => {
        video.onseeked = () => resolve();
        video.onerror = () => reject(new Error(`${media.name}: cannot be read`));
        video.currentTime = target;
      });
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || media.width || 1080;
    canvas.height = video.videoHeight || media.height || 1920;
    canvas.getContext('2d')!.drawImage(video, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error(`${media.name}: cannot be read`);
    const base = media.name.replace(/\.[^.]+$/, '') || 'frame';
    return new File([blob], `${base}-${target.toFixed(2)}s.png`, { type: 'image/png' });
  } finally {
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(url);
  }
}
