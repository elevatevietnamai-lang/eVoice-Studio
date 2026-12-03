"""GET /dub/peaks and /dub/filmstrip — data for the dub timeline's extra tracks.

Peaks cover each rendered line WAV (``track=dub``) or the AI music
(``track=bgm``) and are cached in the job dir by file stamp. The filmstrip is
one ffmpeg-built JPEG sprite, cached beside its layout and rebuilt only when
the video is newer.
"""
from __future__ import annotations

import asyncio
import os
import subprocess

import numpy as np
import pytest

os.environ.setdefault("OMNIVOICE_MODEL", "test")

SR = 16000


def _wav(path, seconds, amplitude=0.5):
    import soundfile as sf

    t = np.arange(int(seconds * SR)) / SR
    sf.write(str(path), (amplitude * np.sin(2 * np.pi * 220 * t)).astype(np.float32), SR)


@pytest.fixture
def env(tmp_path, monkeypatch):
    from api.routers import dub_export

    job_id = "job-tracks"
    job_dir = tmp_path / job_id
    job_dir.mkdir()
    job = {"id": job_id, "seg_order": ["a", "b", "c"], "language_code": "vi"}
    monkeypatch.setattr(dub_export, "DUB_DIR", str(tmp_path))
    monkeypatch.setattr(dub_export, "_get_job", lambda jid: job if jid == job_id else None)
    return {"id": job_id, "dir": job_dir, "job": job, "m": dub_export}


def _peaks(env, **kwargs):
    kwargs.setdefault("track", "dub")
    kwargs.setdefault("lang", None)
    return asyncio.run(env["m"].dub_get_peaks(env["id"], **kwargs))


def test_routes_refuse_cross_site_reads():
    from api.routers import dub_export
    from core.browser_guard import reject_cross_site_get

    for route in dub_export.router.routes:
        if "/dub/peaks" in route.path or "/dub/filmstrip" in route.path:
            assert any(d.dependency is reject_cross_site_get for d in route.dependencies), route.path


def test_bad_ids_and_missing_jobs(env):
    from fastapi import HTTPException

    for job_id, code in (("../etc", 400), ("a/b", 400), ("nope", 404)):
        with pytest.raises(HTTPException) as exc:
            asyncio.run(env["m"].dub_get_peaks(job_id, track="dub", lang=None))
        assert exc.value.status_code == code
        with pytest.raises(HTTPException) as exc:
            asyncio.run(env["m"].dub_get_filmstrip(job_id, h=48))
        assert exc.value.status_code == code
    with pytest.raises(HTTPException) as exc:
        _peaks(env, lang="vi/../x")
    assert exc.value.status_code == 400


def test_dub_peaks_cover_rendered_lines_and_cache(env, monkeypatch):
    from services import timeline_media

    _wav(env["dir"] / "seg_vi_a.wav", 1.0)
    _wav(env["dir"] / "seg_vi_b.wav", 2.5, amplitude=0.25)
    _wav(env["dir"] / "seg_en_c.wav", 1.0)  # another language: not this track

    res = _peaks(env)
    assert res["lang"] == "vi"
    assert [line["id"] for line in res["segments"]] == ["a", "b"]
    first, second = res["segments"]
    assert first["duration"] == pytest.approx(1.0, abs=0.01)
    assert len(first["peaks"]) == 50
    assert max(second["peaks"]) == pytest.approx(0.25, abs=0.01)
    assert (env["dir"] / "peaks_dub_vi.json").is_file()

    def boom(*_args, **_kwargs):
        raise AssertionError("cached peaks must not be recomputed")

    monkeypatch.setattr(timeline_media, "wav_peaks", boom)
    assert _peaks(env) == res

    monkeypatch.undo()
    from api.routers import dub_export

    monkeypatch.setattr(dub_export, "DUB_DIR", str(env["dir"].parent))
    monkeypatch.setattr(dub_export, "_get_job", lambda jid: env["job"] if jid == env["id"] else None)
    _wav(env["dir"] / "seg_vi_a.wav", 2.0)  # re-rendered: new stamp
    assert _peaks(env)["segments"][0]["duration"] == pytest.approx(2.0, abs=0.01)
    assert [line["id"] for line in _peaks(env, lang="en")["segments"]] == ["c"]


def test_legacy_unkeyed_line_names_still_serve(env):
    _wav(env["dir"] / "seg_b.wav", 1.0)
    assert [line["id"] for line in _peaks(env)["segments"]] == ["b"]


def test_music_peaks(env):
    from fastapi import HTTPException

    with pytest.raises(HTTPException) as exc:
        _peaks(env, track="bgm")
    assert exc.value.status_code == 404
    music = env["dir"] / "bgm_ai.wav"
    _wav(music, 3.0, amplitude=0.4)
    env["job"]["bgm"] = {"path": str(music), "revision": 2}
    res = _peaks(env, track="bgm")
    assert res["revision"] == 2
    assert res["duration"] == pytest.approx(3.0, abs=0.01)
    assert 0 < len(res["peaks"]) <= 2048
    # A music path outside the job folder is never read.
    env["job"]["bgm"] = {"path": str(env["dir"].parent.parent / "elsewhere.wav")}
    with pytest.raises(HTTPException):
        _peaks(env, track="bgm")


def test_filmstrip_plan_bounds():
    from services.timeline_media import filmstrip_plan

    assert filmstrip_plan(3600) == {"interval": 15.0, "count": 240, "columns": 20, "rows": 12}
    assert filmstrip_plan(3.2) == {"interval": 1.0, "count": 4, "columns": 4, "rows": 1}
    with pytest.raises(ValueError):
        filmstrip_plan(0)


def test_filmstrip_needs_a_video_with_a_duration(env):
    from fastapi import HTTPException

    with pytest.raises(HTTPException) as exc:
        asyncio.run(env["m"].dub_get_filmstrip(env["id"], h=48))
    assert exc.value.status_code == 404
    audio = env["dir"] / "audio.wav"
    _wav(audio, 1.0)
    env["job"].update(video_path=str(audio), input_type="audio", duration=1.0)
    with pytest.raises(HTTPException) as exc:
        asyncio.run(env["m"].dub_get_filmstrip(env["id"], h=48))
    assert exc.value.status_code == 404


def _ffmpeg():
    from services.ffmpeg_utils import find_ffmpeg

    return find_ffmpeg()  # None when no ffmpeg is installed


@pytest.mark.skipif(_ffmpeg() is None, reason="ffmpeg is not available")
def test_filmstrip_builds_once_and_serves_the_sprite(env, monkeypatch):
    video = env["dir"] / "video.mp4"
    subprocess.run(
        [_ffmpeg(), "-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi",
         "-i", "testsrc=size=160x90:rate=10", "-t", "6", "-pix_fmt", "yuv420p", str(video)],
        check=True,
    )
    env["job"].update(video_path=str(video), input_type="video", duration=6.0)
    meta = asyncio.run(env["m"].dub_get_filmstrip(env["id"], h=48))
    assert meta["interval"] == 1.0 and meta["count"] == 6
    assert (meta["columns"], meta["rows"]) == (6, 1)
    assert meta["tile_height"] == 48
    assert meta["tile_width"] == 86  # 160x90 at 48 px high = 85.3, scaled to an even width
    assert (env["dir"] / "filmstrip_48.jpg").is_file()

    async def no_ffmpeg(*_args, **_kwargs):
        raise AssertionError("a cached filmstrip must not be rebuilt")

    monkeypatch.setattr(env["m"], "run_ffmpeg", no_ffmpeg)
    assert asyncio.run(env["m"].dub_get_filmstrip(env["id"], h=48)) == meta
    response = asyncio.run(env["m"].dub_get_filmstrip_sprite(env["id"], h=48))
    assert response.media_type == "image/jpeg"
    assert "immutable" in response.headers["cache-control"]
