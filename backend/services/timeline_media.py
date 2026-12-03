"""Media summaries for the dub timeline's extra tracks.

* Waveform peaks for rendered dub lines and the AI background music.
* The filmstrip plan and ffmpeg command for the video track's sprite.

Everything here is path-agnostic: callers resolve and contain every path
inside the job directory before handing it over.
"""
from __future__ import annotations

import json
import math
import os

#: Peak buckets per second of audio, and the most one clip may return.
PEAKS_PER_SECOND = 50
MAX_PEAKS_PER_CLIP = 2000
#: Whole-track peaks (background music) use the same budget as /dub/onsets.
MAX_TRACK_PEAKS = 2048

#: Filmstrip limits: frames in one sprite, frames per sprite row, frame height.
MAX_FILMSTRIP_FRAMES = 240
MAX_FILMSTRIP_COLUMNS = 20
MIN_FILMSTRIP_HEIGHT = 24
MAX_FILMSTRIP_HEIGHT = 120


def wav_peaks(path: str, *, per_second: int = PEAKS_PER_SECOND,
              max_points: int = MAX_PEAKS_PER_CLIP) -> tuple[float, list[float]]:
    """Duration in seconds and absolute-peak buckets of an audio file."""
    import numpy as np
    import soundfile as sf

    audio, sr = sf.read(path, dtype="float32", always_2d=True)
    mono = np.abs(np.asarray(audio, dtype=np.float32)).max(axis=1)
    duration = float(mono.size) / float(sr) if sr else 0.0
    if mono.size == 0:
        return duration, []
    count = max(1, min(max_points, int(mono.size), math.ceil(duration * per_second)))
    width = max(1, -(-int(mono.size) // count))
    padded = count * width
    if padded != mono.size:
        mono = np.pad(mono, (0, padded - int(mono.size)))
    peaks = mono.reshape(count, width).max(axis=1)
    return round(duration, 4), [round(float(value), 4) for value in peaks]


def file_stamp(path: str) -> list[int]:
    """Cache key for a rendered file: it changes whenever the file is rewritten."""
    stat = os.stat(path)
    return [int(stat.st_mtime_ns), int(stat.st_size)]


def read_json_cache(path: str) -> dict:
    try:
        with open(path, "r", encoding="utf-8") as handle:
            data = json.load(handle)
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def write_json_cache(path: str, data: dict) -> None:
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as handle:
        json.dump(data, handle)
    os.replace(tmp, path)


def filmstrip_plan(duration: float, *, max_frames: int = MAX_FILMSTRIP_FRAMES,
                   max_columns: int = MAX_FILMSTRIP_COLUMNS) -> dict:
    """One frame every `interval` seconds, laid out `columns` x `rows`.

    Frame k shows the picture at about k·interval and covers
    [k·interval, (k+1)·interval) on the timeline.
    """
    if not (duration > 0):
        raise ValueError("duration must be positive")
    interval = max(1.0, duration / max_frames)
    # Whole tenths keep the fps expression and the cache key stable.
    interval = math.ceil(interval * 10) / 10
    count = max(1, min(max_frames, math.ceil(duration / interval)))
    columns = min(count, max_columns)
    rows = -(-count // columns)
    return {"interval": interval, "count": count, "columns": columns, "rows": rows}


def filmstrip_command(ffmpeg: str, video: str, out: str, plan: dict, height: int) -> list[str]:
    """ffmpeg argv that writes the whole filmstrip as one JPEG sprite."""
    filters = (
        f"fps=1/{plan['interval']},scale=-2:{int(height)},"
        f"tile={plan['columns']}x{plan['rows']}"
    )
    return [
        ffmpeg, "-hide_banner", "-loglevel", "error", "-nostdin", "-y",
        "-i", video, "-an", "-sn", "-vf", filters,
        "-frames:v", "1", "-q:v", "6", "-f", "image2", out,
    ]
