"""Video upscaling to 1080p (services.video_upscale + its router).

No test downloads anything: the pinned zip is replaced by a local one, and the
GPU upscaler by a small script that enlarges frames with ffmpeg, so the real
extract → upscale → 1080p → audio pipeline runs end to end on any CI host.
"""
from __future__ import annotations

import asyncio
import io
import json
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from services.ffmpeg_utils import find_ffmpeg, find_ffprobe

HAS_FFMPEG = bool(find_ffmpeg() and find_ffprobe())


@pytest.fixture()
def vu(monkeypatch, tmp_path):
    import services.media_tools as mt
    import services.video_upscale as mod

    monkeypatch.setattr(mt, "media_tools_dir", lambda: str(tmp_path / "media_tools"))
    monkeypatch.setattr(mod, "DATA_DIR", str(tmp_path / "data"))
    monkeypatch.setattr(mod, "_jobs", {})
    monkeypatch.setattr(mod, "_active_job_id", None)
    return mod


def _fake_zip(vu, extra: dict[str, bytes] | None = None, drop: str | None = None) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        for base in vu._wanted_members():
            if base != drop:
                zf.writestr(("models/" if base.endswith((".param", ".bin")) else "") + base, b"x")
        for name, data in (extra or {}).items():
            zf.writestr(name, data)
    return buf.getvalue()


def _install_from(vu, monkeypatch, payload: bytes, probe=None) -> None:
    def fake_download(url, dest, sha, size, op=None, on_progress=None):
        assert url.startswith("https://github.com/xinntao/Real-ESRGAN/releases/download/v0.2.5.0/")
        Path(dest).write_bytes(payload)
        if on_progress:
            on_progress(1.0)

    monkeypatch.setattr(vu.media_tools, "_download", fake_download)
    monkeypatch.setattr(vu, "_run_probe", probe or (lambda *a: None))


async def _drain(gen):
    return [event async for event in gen]


# ── Planning ────────────────────────────────────────────────────────────────

@pytest.mark.parametrize("size,model,expected", [
    ((640, 480), "realesr-animevideov3", {"scale": 3, "width": 1440, "height": 1080}),
    ((854, 480), "realesrgan-x4plus", {"scale": 4, "width": 1920, "height": 1080}),
    ((720, 1280), "realesr-animevideov3", {"scale": 2, "width": 1080, "height": 1920}),
    ((1280, 720), "realesr-animevideov3", {"scale": 2, "width": 1920, "height": 1080}),
    ((160, 120), "realesr-animevideov3", {"scale": 4, "width": 1440, "height": 1080}),
])
def test_plan_reaches_exactly_1080p_keeping_aspect(vu, size, model, expected):
    assert vu.plan_output(*size, model) == expected


def test_plan_keeps_the_displayed_shape_of_anamorphic_video(vu):
    # DVD 16:9: 720x480 stored, pixels 32:27 wide, shown as 853x480.
    assert vu.plan_output(720, 480, "realesr-animevideov3", 32 / 27) == {
        "scale": 3, "width": 1920, "height": 1080}
    # DVD 4:3: pixels 8:9 narrow, shown as 640x480.
    assert vu.plan_output(720, 480, "realesr-animevideov3", 8 / 9) == {
        "scale": 3, "width": 1440, "height": 1080}


def test_plan_refuses_video_that_is_already_1080p(vu):
    with pytest.raises(vu.UpscaleError) as err:
        vu.plan_output(1920, 1080, vu.DEFAULT_MODEL)
    assert err.value.code == "already_hd"


def test_plan_output_sizes_are_even(vu):
    for w, h in ((853, 480), (481, 641), (333, 250)):
        plan = vu.plan_output(w, h, "realesr-animevideov3")
        assert plan["width"] % 2 == 0 and plan["height"] % 2 == 0
        assert min(plan["width"], plan["height"]) == 1080


def test_frame_rate_parsing(vu):
    assert vu.parse_rate("30000/1001") == pytest.approx(29.97, abs=0.01)
    assert vu.parse_rate("0/0") == 0.0
    assert vu.parse_rate(None) == 0.0


def test_gpu_failures_get_their_own_code(vu):
    exc = subprocess.CalledProcessError(255, "x", stderr="vkCreateInstance failed -9")
    assert vu._upscaler_failure(exc).code == "no_vulkan_gpu"
    exc = subprocess.CalledProcessError(255, "x", stderr="vkAllocateMemory failed")
    assert vu._upscaler_failure(exc).code == "gpu_out_of_memory"


# ── Install ─────────────────────────────────────────────────────────────────

def test_every_desktop_platform_has_a_pinned_build(vu):
    for key in ("win32", "darwin", "darwin_arm64", "linux"):
        asset = vu._PLATFORM_ASSET[key]
        sha, size = vu._ASSETS[asset]
        assert len(sha) == 64 and size > 1_000_000


def test_download_reports_progress_to_a_callback(monkeypatch, tmp_path):
    import hashlib
    import services.media_tools as mt

    body = b"z" * 1000

    class Resp(io.BytesIO):
        headers = {"Content-Length": "1000"}

        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

    monkeypatch.setattr("urllib.request.urlopen", lambda *a, **k: Resp(body))
    seen: list[float] = []
    mt._download("https://example.invalid/a.zip", str(tmp_path / "a.zip"),
                 hashlib.sha256(body).hexdigest(), 1000, on_progress=seen.append)
    assert seen and seen[-1] == 1.0


def test_install_extracts_only_the_engine_files(vu, monkeypatch):
    payload = _fake_zip(vu, extra={"onepiece_demo.mp4": b"v", "../evil.txt": b"e", "input.jpg": b"i"})
    _install_from(vu, monkeypatch, payload)
    events = asyncio.run(_drain(vu.install()))
    assert events[-1] == {"type": "done", "installed": True}
    assert vu.is_installed()
    files = {p.relative_to(vu.engine_dir()).as_posix() for p in vu.engine_dir().rglob("*") if p.is_file()}
    assert files == set(vu._wanted_members().values()) | {".install-complete"}
    assert not (vu.engine_dir().parent / "evil.txt").exists()


def test_install_refuses_an_incomplete_download(vu, monkeypatch):
    _install_from(vu, monkeypatch, _fake_zip(vu, drop="realesrgan-x4plus.bin"))
    with pytest.raises(vu.UpscaleError) as err:
        asyncio.run(_drain(vu.install()))
    assert err.value.code == "install_failed"
    assert not vu.is_installed()


def test_install_without_a_vulkan_gpu_installs_nothing(vu, monkeypatch):
    def no_gpu(*_):
        raise vu.UpscaleError("no_vulkan_gpu", "No Vulkan-capable GPU was found.")

    _install_from(vu, monkeypatch, _fake_zip(vu), probe=no_gpu)
    with pytest.raises(vu.UpscaleError) as err:
        asyncio.run(_drain(vu.install()))
    assert err.value.code == "no_vulkan_gpu"
    assert not vu.engine_dir().exists()


def test_unsupported_platform_is_reported_not_crashed(vu, monkeypatch):
    monkeypatch.setattr(vu.media_tools, "_platform_key", lambda: "linux_arm64")
    assert vu.status()["supported"] is False
    with pytest.raises(vu.UpscaleError) as err:
        asyncio.run(_drain(vu.install()))
    assert err.value.code == "unsupported_platform"


# ── Pipeline ────────────────────────────────────────────────────────────────

_FAKE_UPSCALER = r'''
import os, subprocess, sys, time
src, dst, scale, ffmpeg, delay = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4], float(sys.argv[5])
time.sleep(delay)
for name in sorted(os.listdir(src)):
    subprocess.run([ffmpeg, "-loglevel", "error", "-y", "-i", os.path.join(src, name),
                    "-vf", f"scale=iw*{scale}:ih*{scale}", os.path.join(dst, name)], check=True)
'''


def _make_installed(vu, monkeypatch, tmp_path, delay: float = 0.0) -> None:
    script = tmp_path / "fake_upscaler.py"
    script.write_text(_FAKE_UPSCALER, encoding="utf-8")
    vu.engine_dir().mkdir(parents=True, exist_ok=True)
    monkeypatch.setattr(vu, "is_installed", lambda: True)
    monkeypatch.setattr(vu, "upscaler_cmd", lambda src, dst, model, scale: [
        sys.executable, str(script), str(src), str(dst), str(scale), find_ffmpeg(), str(delay)])


def _sample_video(path: Path, size: str = "64x48", seconds: float = 1.0, sar: str = "1") -> None:
    subprocess.run([find_ffmpeg(), "-loglevel", "error", "-y",
                    "-f", "lavfi", "-i", f"testsrc=size={size}:rate=10:duration={seconds}",
                    "-f", "lavfi", "-i", f"sine=frequency=440:duration={seconds}",
                    "-vf", f"setsar={sar}",
                    "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", str(path)],
                   check=True)


def _probe(path: Path) -> dict:
    out = subprocess.run([find_ffprobe(), "-v", "error", "-print_format", "json", "-show_streams",
                          "-show_format", str(path)], capture_output=True, check=True).stdout
    return json.loads(out)


async def _run_job(vu, video: Path, model: str = "realesr-animevideov3", cancel_after: float | None = None):
    job = vu.new_job(model, video.name)
    shutil.copy(video, job.input)
    vu.start(job)
    if cancel_after is not None:
        await asyncio.sleep(cancel_after)
        vu.cancel(job)
    await asyncio.gather(job.task, return_exceptions=True)
    return job


@pytest.mark.skipif(not HAS_FFMPEG, reason="ffmpeg required")
def test_pipeline_outputs_1080p_with_the_original_audio(vu, monkeypatch, tmp_path):
    _make_installed(vu, monkeypatch, tmp_path)
    video = tmp_path / "clip.mp4"
    _sample_video(video)
    job = asyncio.run(_run_job(vu, video))
    assert job.state == "done", job.snapshot()
    info = _probe(job.result_path())
    streams = {s["codec_type"]: s for s in info["streams"]}
    assert (streams["video"]["width"], streams["video"]["height"]) == (1440, 1080)
    assert streams["audio"]["codec_name"] == "aac"
    assert int(streams["video"]["nb_frames"]) == 10
    assert float(info["format"]["duration"]) == pytest.approx(1.0, abs=0.15)
    # RGB frames are converted with the HD matrix and tagged, so players show true colours.
    assert streams["video"].get("color_space") == "bt709"
    assert streams["video"].get("color_primaries") == "bt709"
    assert streams["video"].get("color_transfer") == "bt709"
    # Scratch frames and the uploaded copy are gone; only the result stays.
    assert sorted(p.name for p in job.dir.iterdir()) == ["upscaled.mp4"]
    assert vu.status()["active_job"] is None


@pytest.mark.skipif(not HAS_FFMPEG, reason="ffmpeg required")
def test_anamorphic_source_comes_out_in_its_displayed_shape(vu, monkeypatch, tmp_path):
    _make_installed(vu, monkeypatch, tmp_path)
    video = tmp_path / "dvd.mp4"
    _sample_video(video, size="72x48", seconds=0.3, sar="32/27")
    job = asyncio.run(_run_job(vu, video))
    assert job.state == "done", job.snapshot()
    stream = next(s for s in _probe(job.result_path())["streams"] if s["codec_type"] == "video")
    assert (stream["width"], stream["height"]) == (1920, 1080)
    assert stream.get("sample_aspect_ratio", "1:1") in ("1:1", "0:1")


@pytest.mark.skipif(not HAS_FFMPEG, reason="ffmpeg required")
def test_ffmpeg_older_than_5_1_falls_back_to_vsync(vu, monkeypatch, tmp_path):
    _make_installed(vu, monkeypatch, tmp_path)
    real_run = vu._run
    seen: list[list[str]] = []

    async def old_ffmpeg(job, cmd, **kwargs):
        seen.append(list(cmd))
        if "-fps_mode" in cmd:
            raise subprocess.CalledProcessError(
                1, cmd[0], stderr="Unrecognized option 'fps_mode'. Error splitting the argument list")
        return await real_run(job, cmd, **kwargs)

    monkeypatch.setattr(vu, "_run", old_ffmpeg)
    video = tmp_path / "clip.mp4"
    _sample_video(video, seconds=0.3)
    job = asyncio.run(_run_job(vu, video))
    assert job.state == "done", job.snapshot()
    assert any("-vsync" in cmd for cmd in seen)


@pytest.mark.skipif(not HAS_FFMPEG, reason="ffmpeg required")
def test_cancel_stops_the_job_and_cleans_up(vu, monkeypatch, tmp_path):
    _make_installed(vu, monkeypatch, tmp_path, delay=30)
    video = tmp_path / "clip.mp4"
    _sample_video(video)
    job = asyncio.run(_run_job(vu, video, cancel_after=2.0))
    assert job.state == "cancelled"
    assert not job.result_path().exists()
    assert not (job.dir / "work").exists()
    assert vu.status()["active_job"] is None


@pytest.mark.skipif(not HAS_FFMPEG, reason="ffmpeg required")
def test_hd_source_fails_with_a_clear_code(vu, monkeypatch, tmp_path):
    _make_installed(vu, monkeypatch, tmp_path)
    video = tmp_path / "hd.mp4"
    _sample_video(video, size="1920x1080", seconds=0.2)
    job = asyncio.run(_run_job(vu, video))
    assert (job.state, job.error) == ("error", "already_hd")


def test_new_job_sweeps_scratch_left_by_a_previous_backend(vu):
    stray = vu.jobs_root() / "0011223344556677" / "work" / "frames"
    stray.mkdir(parents=True)
    (stray / "00000001.png").write_bytes(b"x")
    job = vu.new_job(vu.DEFAULT_MODEL, "a.mp4")
    assert not (vu.jobs_root() / "0011223344556677").exists()
    assert job.dir.is_dir()
    vu.discard_job(job)


def test_shutdown_cancels_running_jobs(vu):
    class Proc:
        returncode = None
        killed = False

        def kill(self):
            self.killed = True

    job = vu.new_job(vu.DEFAULT_MODEL, "a.mp4")
    job.state = "running"
    proc = Proc()
    job.procs.append(proc)
    vu.shutdown()
    assert proc.killed


def test_only_one_job_runs_at_a_time(vu):
    first = vu.new_job(vu.DEFAULT_MODEL, "a.mp4")
    with pytest.raises(vu.UpscaleError) as err:
        vu.new_job(vu.DEFAULT_MODEL, "b.mp4")
    assert err.value.code == "busy"
    vu.discard_job(first)
    vu.discard_job(vu.new_job(vu.DEFAULT_MODEL, "b.mp4"))


# ── Router ──────────────────────────────────────────────────────────────────

def _client():
    from main import app
    return TestClient(app, client=("127.0.0.1", 50000))


def test_status_route_reports_install_state(vu):
    data = _client().get("/video-upscale/status").json()
    assert data["installed"] is False
    assert data["source"] == "github.com/xinntao/Real-ESRGAN"
    assert data["models"] == ["realesrgan-x4plus", "realesr-animevideov3"]


def test_creating_a_job_needs_the_engine(vu):
    res = _client().post("/video-upscale/jobs", files={"video": ("a.mp4", b"x", "video/mp4")})
    assert res.status_code == 409
    assert res.json()["detail"]["error"] == "not_installed"


def test_job_routes_validate_ids(vu):
    client = _client()
    assert client.get("/video-upscale/jobs/not-an-id").status_code == 400
    assert client.get("/video-upscale/jobs/0123456789abcdef").status_code == 404
    assert client.get("/video-upscale/jobs/0123456789abcdef/result").status_code == 404


def test_install_stream_is_local_only(vu):
    from main import app
    remote = TestClient(app, client=("172.17.0.1", 50000))
    assert remote.get("/video-upscale/install-stream").status_code in (401, 403)
