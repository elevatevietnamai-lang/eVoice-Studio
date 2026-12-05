"""Video upscaling to 1080p with Real-ESRGAN (ncnn/Vulkan).

Engine (decision record)
------------------------
``realesrgan-ncnn-vulkan`` is a self-contained native program (MIT) that runs
the Real-ESRGAN models (BSD-3-Clause) on any GPU through Vulkan: NVIDIA, AMD
and Intel on Windows/Linux, Apple Silicon and Intel Macs through MoltenVK. It
needs no torch, no Python environment and no CUDA, so the same default works
on every desktop platform. The official release zip already carries the
models, so one pinned, SHA-256-verified download installs everything. It is
fetched only when the user clicks Install, after the UI has shown its size and
origin, into ``DATA_DIR/media_tools`` next to the bundled ffmpeg.

Pipeline
--------
ffmpeg extracts the frames at the source's average frame rate (constant rate,
so variable-rate phone clips keep audio sync), the upscaler enlarges them in
batches, each batch is scaled to exactly 1080p (short side, aspect kept,
Lanczos) and encoded as a segment, and the segments are joined with the
untouched source audio. Batching bounds the disk used by enlarged frames.
"""
from __future__ import annotations

import asyncio
import json
import logging
import math
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import uuid
import zipfile
from dataclasses import dataclass, field
from pathlib import Path
from typing import AsyncIterator, Optional

from core.config import DATA_DIR
from services import media_tools
from services.ffmpeg_utils import find_ffmpeg, find_ffprobe, spawn_subprocess

logger = logging.getLogger("omnivoice.video_upscale")

# ── Pinned engine build ─────────────────────────────────────────────────────
_ESRGAN_REPO = "xinntao/Real-ESRGAN"
_ESRGAN_RELEASE = "v0.2.5.0"
_ESRGAN_BUILD = "20220424"

#: release asset → (sha256, size in bytes), hashed from the downloaded zips.
_ASSETS = {
    "windows": ("abc02804e17982a3be33675e4d471e91ea374e65b70167abc09e31acb412802d", 45474481),
    "macos": ("e0ad05580abfeb25f8d8fb55aaf7bedf552c375b5b4d9bd3c8d59764d2cc333a", 51817124),
    "ubuntu": ("e5aa6eb131234b87c0c51f82b89390f5e3e642b7b70f2b9bbe95b6a285a40c96", 46931474),
}
#: media_tools platform key → release asset. The macOS binary is universal
#: (x86_64 + arm64). Windows ARM64 runs the x64 build under emulation.
_PLATFORM_ASSET = {"win32": "windows", "darwin": "macos", "darwin_arm64": "macos", "linux": "ubuntu"}

#: model → scales it supports. ``realesrgan-x4plus`` is the general model for
#: live action; ``realesr-animevideov3`` is a small, fast model for animation.
MODELS: dict[str, tuple[int, ...]] = {
    "realesrgan-x4plus": (4,),
    "realesr-animevideov3": (2, 3, 4),
}
DEFAULT_MODEL = "realesrgan-x4plus"
TARGET_SHORT_SIDE = 1080
BATCH_FRAMES = 120

_MP4_AUDIO = {"aac", "mp3", "ac3", "eac3", "alac", "opus", "flac"}
_VULKAN_HINTS = ("vkcreateinstance", "invalid gpu device", "vkenumeratephysicaldevices",
                 "libvulkan", "vulkan-1.dll", "no gpu", "gpu device")


class UpscaleError(RuntimeError):
    """A failure the UI can explain: ``code`` picks the translated message."""

    def __init__(self, code: str, message: str, **detail):
        super().__init__(message)
        self.code = code
        self.detail = detail


# ── Paths / install state ───────────────────────────────────────────────────

def platform_asset() -> Optional[str]:
    return _PLATFORM_ASSET.get(media_tools._platform_key())


def engine_dir() -> Path:
    return Path(media_tools.media_tools_dir()) / f"realesrgan-{_ESRGAN_BUILD}"


def _exe_name() -> str:
    return "realesrgan-ncnn-vulkan.exe" if sys.platform == "win32" else "realesrgan-ncnn-vulkan"


def binary_path() -> Path:
    return engine_dir() / _exe_name()


def models_dir() -> Path:
    return engine_dir() / "models"


def _marker() -> Path:
    return engine_dir() / ".install-complete"


def _wanted_members() -> dict[str, str]:
    """Archive basename → path relative to the engine dir. Nothing else is extracted."""
    wanted = {_exe_name(): _exe_name()}
    if sys.platform == "win32":
        wanted["vcomp140.dll"] = "vcomp140.dll"  # OpenMP runtime the exe links against
    for model, scales in MODELS.items():
        names = [model] if scales == (4,) else [f"{model}-x{s}" for s in scales]
        for name in names:
            for ext in ("param", "bin"):
                wanted[f"{name}.{ext}"] = f"models/{name}.{ext}"
    return wanted


def is_installed() -> bool:
    if not _marker().is_file() or not binary_path().is_file():
        return False
    return all((engine_dir() / rel).is_file() for rel in _wanted_members().values())


def _download_url(asset: str) -> str:
    return (f"https://github.com/{_ESRGAN_REPO}/releases/download/{_ESRGAN_RELEASE}/"
            f"realesrgan-ncnn-vulkan-{_ESRGAN_BUILD}-{asset}.zip")


def status() -> dict:
    asset = platform_asset()
    with _jobs_lock:
        active = _active_job_id
    return {
        "installed": is_installed(),
        "supported": asset is not None,
        "download_bytes": _ASSETS[asset][1] if asset else None,
        "source": f"github.com/{_ESRGAN_REPO}",
        "models": list(MODELS),
        "default_model": DEFAULT_MODEL,
        "target_short_side": TARGET_SHORT_SIDE,
        "active_job": active,
    }


# ── Install ─────────────────────────────────────────────────────────────────

_install_lock = asyncio.Lock()


def _extract(zip_path: str, staged: Path) -> None:
    wanted = _wanted_members()
    found: set[str] = set()
    with zipfile.ZipFile(zip_path) as zf:
        for member in zf.infolist():
            base = os.path.basename(member.filename)
            # Flatten by basename and honour only our own layout: immune to zip-slip.
            if member.is_dir() or base not in wanted:
                continue
            out = staged / wanted[base]
            out.parent.mkdir(parents=True, exist_ok=True)
            with zf.open(member) as src, open(out, "wb") as dst:
                shutil.copyfileobj(src, dst)
            os.chmod(out, 0o700)
            found.add(base)
    missing = sorted(set(wanted) - found)
    if missing:
        raise UpscaleError("install_failed", f"The download is missing {', '.join(missing)}.")


def _gpu_error(text: str) -> bool:
    low = text.lower()
    return any(hint in low for hint in _VULKAN_HINTS)


def _run_probe(binary: Path, models: Path, work: Path) -> None:
    """Upscale one tiny frame: proves the binary runs and a Vulkan GPU answers."""
    ffmpeg = find_ffmpeg()
    if not ffmpeg:
        raise UpscaleError("ffmpeg_missing", "The media engine (ffmpeg) is not available yet.")
    src, out = work / "probe.png", work / "probe-x2.png"
    subprocess.run([ffmpeg, "-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i",
                    "color=c=gray:s=32x32", "-frames:v", "1", str(src)],
                   capture_output=True, timeout=60, check=True)
    proc = subprocess.run(
        [str(binary), "-i", str(src), "-o", str(out), "-n", "realesr-animevideov3",
         "-s", "2", "-m", str(models)],
        capture_output=True, timeout=180, cwd=str(binary.parent), **_no_window())
    text = (proc.stderr or b"").decode("utf-8", "replace") + (proc.stdout or b"").decode("utf-8", "replace")
    # ncnn tools can exit 0 without writing anything when no GPU is usable.
    if proc.returncode != 0 or not out.is_file() or out.stat().st_size == 0:
        if _gpu_error(text) or proc.returncode == 0:
            raise UpscaleError("no_vulkan_gpu", "No Vulkan-capable GPU was found.", log=text[-800:])
        raise UpscaleError("install_failed", f"The upscaler did not run (exit {proc.returncode}).",
                           log=text[-800:])


def _no_window() -> dict:
    if sys.platform == "win32":
        return {"creationflags": getattr(subprocess, "CREATE_NO_WINDOW", 0)}
    return {}


def _install_sync(progress) -> None:
    asset = platform_asset()
    if asset is None:
        raise UpscaleError("unsupported_platform",
                           "Video upscaling has no build for this computer's processor.")
    sha, size = _ASSETS[asset]
    target = engine_dir()
    target.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=str(target.parent), prefix=".upscale-") as tmp:
        zip_path = os.path.join(tmp, "engine.zip")
        progress(0.0, "download")
        media_tools._download(_download_url(asset), zip_path, sha, size,
                              on_progress=lambda f: progress(f * 0.85, "download"))
        progress(0.86, "extract")
        staged = Path(tmp) / "staged"
        staged.mkdir()
        _extract(zip_path, staged)
        progress(0.92, "verify")
        _run_probe(staged / _exe_name(), staged / "models", Path(tmp))
        (staged / ".install-complete").write_text(
            json.dumps({"release": _ESRGAN_RELEASE, "build": _ESRGAN_BUILD, "asset": asset}),
            encoding="utf-8")
        media_tools._install_staged_directory(str(staged), str(target))
    progress(1.0, "done")


async def install() -> AsyncIterator[dict]:
    """Download, verify and probe the engine. Yields progress events."""
    async with _install_lock:
        if is_installed():
            yield {"type": "done", "installed": True}
            return
        state = {"progress": 0.0, "stage": "download"}

        def progress(value: float, stage: str) -> None:
            state.update(progress=value, stage=stage)

        task = asyncio.ensure_future(asyncio.to_thread(_install_sync, progress))
        last = None
        while not task.done():
            snap = (round(state["progress"], 3), state["stage"])
            if snap != last:
                last = snap
                yield {"type": "progress", "progress": snap[0], "stage": snap[1]}
            await asyncio.sleep(0.25)
        task.result()  # re-raises install failures
        yield {"type": "done", "installed": True}


# ── Planning (pure) ─────────────────────────────────────────────────────────

def _aligned(value: float) -> int:
    """Round to a multiple of 8: even for yuv420p, and standard sizes come out
    exact (854x480 gives 1920, not 1922). The aspect error stays under 0.4%."""
    return max(8, int(round(value / 8.0)) * 8)


def plan_output(width: int, height: int, model: str, sar: float = 1.0) -> dict:
    """Pick the model scale and the exact 1080p output size for a source.

    "1080p" means the short side of the *displayed* picture becomes 1080, so
    portrait clips come out 1080 wide and anamorphic sources (non-square
    pixels, e.g. DVD 720x480) keep the shape they are shown with. The other
    side keeps the aspect ratio (see ``_aligned``); the output has square pixels.
    """
    if model not in MODELS:
        raise UpscaleError("bad_model", f"Unknown upscaling model: {model}")
    if width <= 0 or height <= 0:
        raise UpscaleError("no_video_stream", "The file has no readable video picture.")
    shown_w = width * (sar if sar > 0 else 1.0)
    if min(shown_w, height) >= TARGET_SHORT_SIDE:
        raise UpscaleError("already_hd", "This video is already 1080p or larger.",
                           width=width, height=height)
    if shown_w <= height:
        out_w, out_h = TARGET_SHORT_SIDE, _aligned(height * TARGET_SHORT_SIDE / shown_w)
    else:
        out_w, out_h = _aligned(shown_w * TARGET_SHORT_SIDE / height), TARGET_SHORT_SIDE
    # The model enlarges stored pixels: it must reach the output on both axes.
    needed = max(out_w / width, out_h / height)
    scales = MODELS[model]
    scale = next((s for s in scales if s >= needed - 1e-6), scales[-1])
    return {"scale": scale, "width": out_w, "height": out_h}


def parse_rate(text: str | None) -> float:
    if not text:
        return 0.0
    try:
        if "/" in text:
            num, den = text.split("/", 1)
            return float(num) / float(den) if float(den) else 0.0
        return float(text)
    except ValueError:
        return 0.0


def estimate_disk_bytes(width: int, height: int, frames: int, scale: int, out_w: int, out_h: int) -> int:
    """Generous upper bound of the scratch space a job needs at its peak."""
    source_frames = frames * width * height * 2          # PNG of the source frames
    batch = BATCH_FRAMES * width * height * scale * scale * 3  # one batch of enlarged PNGs
    segments = frames * out_w * out_h // 8               # encoded 1080p video, generous
    return source_frames + batch + 2 * segments + 512 * 1024 * 1024


# ── Jobs ────────────────────────────────────────────────────────────────────

@dataclass
class Job:
    id: str
    dir: Path
    input: Path
    model: str
    name: str
    state: str = "queued"  # queued | running | done | error | cancelled
    stage: str = "queued"
    progress: float = 0.0
    error: Optional[str] = None
    message: Optional[str] = None
    detail: dict = field(default_factory=dict)
    source: dict = field(default_factory=dict)
    output: dict = field(default_factory=dict)
    started_at: float = field(default_factory=time.time)
    task: Optional[asyncio.Task] = None
    procs: list = field(default_factory=list)

    def snapshot(self) -> dict:
        return {"id": self.id, "state": self.state, "stage": self.stage,
                "progress": round(self.progress, 4), "error": self.error, "message": self.message,
                "detail": self.detail, "model": self.model, "name": self.name,
                "source": self.source, "output": self.output,
                "result_ready": self.state == "done" and self.result_path().is_file()}

    def result_path(self) -> Path:
        return self.dir / "upscaled.mp4"


_jobs: dict[str, Job] = {}
_jobs_lock = threading.Lock()
_active_job_id: Optional[str] = None


def jobs_root() -> Path:
    return Path(DATA_DIR) / "video_upscale"


def get_job(job_id: str) -> Optional[Job]:
    with _jobs_lock:
        return _jobs.get(job_id)


def new_job(model: str, filename: str) -> Job:
    """Reserve the single job slot and a fresh directory for the upload."""
    global _active_job_id
    if model not in MODELS:
        raise UpscaleError("bad_model", f"Unknown upscaling model: {model}")
    with _jobs_lock:
        if _active_job_id and _jobs.get(_active_job_id) and _jobs[_active_job_id].state in ("queued", "running"):
            raise UpscaleError("busy", "Another video is being upscaled.")
        job_id = uuid.uuid4().hex[:16]
        ext = os.path.splitext(filename or "")[1].lower()
        ext = ext if ext and len(ext) <= 6 and ext[1:].isalnum() else ".mp4"
        job_dir = jobs_root() / job_id
        # One result is kept at a time: the previous job's files go when a new one
        # starts, including scratch left by a backend that quit or crashed mid-job.
        for old_id, old in list(_jobs.items()):
            if old.state not in ("queued", "running"):
                _jobs.pop(old_id, None)
        live = {j.dir.name for j in _jobs.values()}
        if jobs_root().is_dir():
            for stray in jobs_root().iterdir():
                if stray.is_dir() and stray.name not in live:
                    shutil.rmtree(stray, ignore_errors=True)
        job_dir.mkdir(parents=True, exist_ok=True)
        stem = os.path.splitext(os.path.basename(filename or "video"))[0][:80] or "video"
        job = Job(id=job_id, dir=job_dir, input=job_dir / f"input{ext}", model=model, name=stem)
        _jobs[job_id] = job
        _active_job_id = job_id
        return job


def discard_job(job: Job) -> None:
    """Drop a job that never started (upload failed)."""
    global _active_job_id
    with _jobs_lock:
        _jobs.pop(job.id, None)
        if _active_job_id == job.id:
            _active_job_id = None
    shutil.rmtree(job.dir, ignore_errors=True)


def start(job: Job) -> None:
    job.task = asyncio.ensure_future(_run_job(job))


def cancel(job: Job) -> bool:
    if job.state not in ("queued", "running"):
        return False
    _kill_all(job)
    if job.task and not job.task.done():
        job.task.cancel()
    return True


def shutdown() -> None:
    """Backend is quitting: stop the upscaler and ffmpeg so they do not hold the GPU."""
    with _jobs_lock:
        jobs = list(_jobs.values())
    for job in jobs:
        cancel(job)


def _kill_all(job: Job) -> None:
    for proc in list(job.procs):
        try:
            if proc.returncode is None:
                proc.kill()
        except Exception:  # already gone
            pass


async def _run(job: Job, cmd: list[str], *, cwd: Optional[str] = None,
               watch: Optional[tuple[Path, int, float, float]] = None) -> str:
    """Run one step. ``watch`` = (dir, expected files, progress from, progress to)."""
    proc = await spawn_subprocess(*cmd, cwd=cwd, stdout=asyncio.subprocess.DEVNULL,
                                  stderr=asyncio.subprocess.PIPE, **_no_window())
    job.procs.append(proc)
    poller = None
    if watch:
        folder, expected, lo, hi = watch

        async def poll():
            while True:
                await asyncio.sleep(0.5)
                try:
                    done = sum(1 for _ in os.scandir(folder))
                except OSError:
                    done = 0
                job.progress = lo + (hi - lo) * min(done / max(expected, 1), 1.0)

        poller = asyncio.ensure_future(poll())
    try:
        _, err = await proc.communicate()
    finally:
        if poller:
            poller.cancel()
        if proc.returncode is None:
            proc.kill()
            await proc.wait()
        if proc in job.procs:
            job.procs.remove(proc)
    text = (err or b"").decode("utf-8", "replace")
    if proc.returncode != 0:
        raise subprocess.CalledProcessError(proc.returncode, cmd[0], stderr=text)
    return text


async def probe_video(path: Path) -> dict:
    ffprobe = find_ffprobe()
    if not ffprobe:
        raise UpscaleError("ffmpeg_missing", "The media engine (ffprobe) is not available yet.")
    proc = await spawn_subprocess(
        ffprobe, "-v", "error", "-print_format", "json", "-show_format", "-show_streams", str(path),
        stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE, **_no_window())
    out, _ = await proc.communicate()
    try:
        data = json.loads(out or b"{}")
    except json.JSONDecodeError:
        data = {}
    streams = data.get("streams") or []
    video = next((s for s in streams if s.get("codec_type") == "video"
                  and not (s.get("disposition") or {}).get("attached_pic")), None)
    if not video:
        raise UpscaleError("no_video_stream", "The file has no readable video picture.")
    audio = next((s for s in streams if s.get("codec_type") == "audio"), None)
    width, height = int(video.get("width") or 0), int(video.get("height") or 0)
    rotation = 0
    for side in video.get("side_data_list") or []:
        if "rotation" in side:
            rotation = abs(int(side.get("rotation") or 0)) % 180
    if rotation == 90:  # phone clips: ffmpeg auto-rotates, so the frames come out swapped
        width, height = height, width
    rate = video.get("avg_frame_rate") or ""
    fps = parse_rate(rate)
    if not (0 < fps <= 240):
        rate = video.get("r_frame_rate") or ""
        fps = parse_rate(rate)
    if not (0 < fps <= 240):
        rate, fps = "30", 30.0
    sar = parse_rate((video.get("sample_aspect_ratio") or "1:1").replace(":", "/")) or 1.0
    if rotation == 90 and sar != 1.0:
        sar = 1.0 / sar
    duration = float(video.get("duration") or (data.get("format") or {}).get("duration") or 0)
    return {"width": width, "height": height, "sar": round(sar, 6), "fps": round(fps, 6),
            # The exact rational (30000/1001) keeps long clips in sync; a rounded float drifts.
            "rate": rate if "/" in rate else f"{fps:g}",
            "duration": round(duration, 3), "audio_codec": audio.get("codec_name") if audio else None}


def upscaler_cmd(src: Path, dst: Path, model: str, scale: int) -> list[str]:
    """Upscale every frame in ``src`` into ``dst`` (same file names)."""
    return [str(binary_path()), "-i", str(src), "-o", str(dst), "-n", model, "-s", str(scale),
            "-f", "png", "-m", str(models_dir())]


def _encoder_args(ffmpeg: str) -> list[str]:
    try:
        listing = subprocess.run([ffmpeg, "-hide_banner", "-encoders"], capture_output=True,
                                 text=True, timeout=30, **_no_window()).stdout
    except Exception:
        listing = ""
    if "libx264" in listing:
        return ["-c:v", "libx264", "-preset", "medium", "-crf", "18"]
    return ["-c:v", "mpeg4", "-q:v", "2"]


def _upscaler_failure(exc: subprocess.CalledProcessError) -> UpscaleError:
    text = exc.stderr or ""
    if _gpu_error(text):
        return UpscaleError("no_vulkan_gpu", "No Vulkan-capable GPU was found.", log=text[-800:])
    low = text.lower()
    if "out of memory" in low or "vkallocatememory" in low:
        return UpscaleError("gpu_out_of_memory", "The GPU ran out of memory.", log=text[-800:])
    return UpscaleError("upscale_failed", f"The upscaler stopped (exit {exc.returncode}).",
                        log=text[-800:])


async def _run_job(job: Job) -> None:
    global _active_job_id
    from services import gpu_exclusive

    work = job.dir / "work"
    try:
        job.state, job.stage = "running", "probe"
        if not is_installed():
            raise UpscaleError("not_installed", "Install the upscaling engine first.")
        ffmpeg = find_ffmpeg()
        if not ffmpeg:
            raise UpscaleError("ffmpeg_missing", "The media engine (ffmpeg) is not available yet.")
        info = await probe_video(job.input)
        plan = plan_output(info["width"], info["height"], job.model, info.get("sar", 1.0))
        job.source = info
        job.output = {"width": plan["width"], "height": plan["height"], "scale": plan["scale"]}
        expected = max(1, int(math.ceil(info["duration"] * info["fps"]))) if info["duration"] else 1
        need = estimate_disk_bytes(info["width"], info["height"], expected, plan["scale"],
                                   plan["width"], plan["height"])
        free = shutil.disk_usage(str(job.dir)).free
        if free < need:
            raise UpscaleError("disk_full", "Not enough free disk space.",
                               need_gb=round(need / 1e9, 1), free_gb=round(free / 1e9, 1))

        async with gpu_exclusive.dub_job():
            shutil.rmtree(work, ignore_errors=True)
            frames, batch_in, batch_out, segments = (work / "frames", work / "batch_in",
                                                     work / "batch_out", work / "segments")
            for folder in (frames, batch_in, batch_out, segments):
                folder.mkdir(parents=True)
            fps = info["rate"]

            # 1. Frames at a constant rate equal to the source's average rate.
            job.stage = "extract"
            extract = [ffmpeg, "-hide_banner", "-loglevel", "error", "-nostdin", "-y",
                       "-i", str(job.input), "-map", "0:v:0", "-fps_mode", "cfr", "-r", fps,
                       "-pix_fmt", "rgb24", str(frames / "%08d.png")]
            try:
                await _run(job, extract, watch=(frames, expected, 0.0, 0.08))
            except subprocess.CalledProcessError as exc:
                if "fps_mode" not in (exc.stderr or ""):
                    raise
                # ffmpeg older than 5.1 (e.g. a system copy on Ubuntu 22.04) only knows -vsync.
                for path in frames.iterdir():
                    path.unlink()
                i = extract.index("-fps_mode")
                extract[i:i + 2] = ["-vsync", "cfr"]
                await _run(job, extract, watch=(frames, expected, 0.0, 0.08))
            names = sorted(entry.name for entry in os.scandir(frames))
            if not names:
                raise UpscaleError("no_video_stream", "No frames could be read from the video.")
            total = len(names)

            # 2. Enlarge in batches; each batch becomes one 1080p segment.
            job.stage = "upscale"
            encoder = _encoder_args(ffmpeg)
            listing: list[str] = []
            for index in range(0, total, BATCH_FRAMES):
                chunk = names[index:index + BATCH_FRAMES]
                for name in chunk:
                    os.replace(frames / name, batch_in / name)
                lo = 0.08 + 0.88 * index / total
                hi = 0.08 + 0.88 * (index + len(chunk)) / total
                try:
                    await _run(job, upscaler_cmd(batch_in, batch_out, job.model, plan["scale"]),
                               cwd=str(engine_dir()),
                               watch=(batch_out, len(chunk), lo, lo + (hi - lo) * 0.9))
                except subprocess.CalledProcessError as exc:
                    raise _upscaler_failure(exc) from exc
                made = {entry.name for entry in os.scandir(batch_out)}
                if made != set(chunk):
                    raise UpscaleError("upscale_failed",
                                       f"The upscaler produced {len(made)} of {len(chunk)} frames.")
                segment = segments / f"{index // BATCH_FRAMES:06d}.mp4"
                await _run(job, [ffmpeg, "-hide_banner", "-loglevel", "error", "-nostdin", "-y",
                                 "-framerate", fps, "-start_number", str(int(chunk[0][:8])),
                                 "-i", str(batch_out / "%08d.png"), "-frames:v", str(len(chunk)),
                                 # Frames are RGB: convert with the HD (BT.709) matrix and tag it
                                 # (setparams; encoder flags lose to the untagged PNG frames),
                                 # or players show shifted colours.
                                 "-vf", f"scale={plan['width']}:{plan['height']}:flags=lanczos:"
                                        "out_color_matrix=bt709:out_range=tv,setsar=1,format=yuv420p,"
                                        "setparams=color_primaries=bt709:color_trc=bt709:"
                                        "colorspace=bt709:range=tv",
                                 *encoder, "-r", fps, str(segment)])
                quoted = segment.as_posix().replace("'", "'\\''")
                listing.append(f"file '{quoted}'")
                for folder in (batch_in, batch_out):
                    shutil.rmtree(folder)
                    folder.mkdir()
                job.progress = hi

            # 3. Join the segments and put the original audio back.
            job.stage = "finalize"
            concat = work / "segments.txt"
            concat.write_text("\n".join(listing) + "\n", encoding="utf-8")
            codec = info.get("audio_codec")
            audio = (["-c:a", "copy"] if codec in _MP4_AUDIO else ["-c:a", "aac", "-b:a", "192k"])
            tmp_out = job.dir / "upscaled.tmp.mp4"
            await _run(job, [ffmpeg, "-hide_banner", "-loglevel", "error", "-nostdin", "-y",
                             "-f", "concat", "-safe", "0", "-i", str(concat), "-i", str(job.input),
                             "-map", "0:v:0", "-map", "1:a?", "-c:v", "copy", *audio,
                             "-movflags", "+faststart", str(tmp_out)])
            os.replace(tmp_out, job.result_path())
        job.progress, job.stage, job.state = 1.0, "done", "done"
        logger.info("video upscale %s done: %sx%s → %sx%s, %d frames", job.id, info["width"],
                    info["height"], plan["width"], plan["height"], total)
    except asyncio.CancelledError:
        job.state, job.stage = "cancelled", "cancelled"
    except UpscaleError as exc:
        job.state, job.error, job.message, job.detail = "error", exc.code, str(exc), exc.detail
        logger.warning("video upscale %s failed: %s %s", job.id, exc.code, exc)
    except gpu_exclusive.GpuBusy as exc:
        job.state, job.error, job.message = "error", "gpu_busy", str(exc)
    except subprocess.CalledProcessError as exc:
        text = exc.stderr or ""
        code = "disk_full" if "no space left" in text.lower() else "ffmpeg_failed"
        job.state, job.error, job.message = "error", code, "The media engine stopped."
        job.detail = {"log": text[-800:]}
        logger.warning("video upscale %s ffmpeg failed: %s", job.id, text[-400:])
    except Exception as exc:  # never leave a job stuck in "running"
        job.state, job.error, job.message = "error", "upscale_failed", str(exc)[-300:]
        logger.exception("video upscale %s crashed", job.id)
    finally:
        _kill_all(job)
        shutil.rmtree(work, ignore_errors=True)
        if job.state != "done":
            for leftover in (job.dir / "upscaled.tmp.mp4",):
                leftover.unlink(missing_ok=True)
        try:
            job.input.unlink(missing_ok=True)
        except OSError:
            pass
        with _jobs_lock:
            if _active_job_id == job.id:
                _active_job_id = None
