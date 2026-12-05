"""Video upscaling to 1080p (Tools → Upscale video).

The engine is a pinned download the user starts from the page
(``install-stream``). A job is created by uploading the video; it then runs in
the background so leaving the page does not stop it. The page polls the job,
can cancel it, and downloads the result.
"""
from __future__ import annotations

import json
import logging
import re

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse, StreamingResponse

from api.dependencies import require_admin, require_desktop, require_local
from core.browser_guard import reject_cross_site_get
from services import video_upscale

router = APIRouter()
logger = logging.getLogger("omnivoice.api")

_JOB_RE = re.compile(r"[0-9a-f]{16}")
_UPLOAD_CHUNK_BYTES = 4 * 1024 * 1024


def _sse(event: str, payload: dict) -> bytes:
    return f"event: {event}\ndata: {json.dumps(payload, ensure_ascii=False)}\n\n".encode("utf-8")


def _error(exc: video_upscale.UpscaleError, status: int = 400) -> HTTPException:
    return HTTPException(status_code=status,
                         detail={"error": exc.code, "message": str(exc), **exc.detail})


def _job_or_404(job_id: str) -> video_upscale.Job:
    if not _JOB_RE.fullmatch(job_id or ""):
        raise HTTPException(status_code=400, detail="Invalid job id")
    job = video_upscale.get_job(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    return job


@router.get("/video-upscale/status")
def upscale_status():
    return video_upscale.status()


@router.get("/video-upscale/install-stream",
            dependencies=[Depends(reject_cross_site_get), Depends(require_local), Depends(require_admin),
                          Depends(require_desktop)])
async def upscale_install_stream():
    async def gen():
        try:
            async for event in video_upscale.install():
                kind = event.pop("type", "progress")
                yield _sse(kind, event)
        except video_upscale.UpscaleError as exc:
            yield _sse("error", {"error": exc.code, "reason": str(exc)})
        except Exception as exc:  # download / checksum / filesystem failures
            logger.warning("video upscale install failed: %s", exc)
            yield _sse("error", {"error": "install_failed", "reason": str(exc)[-1500:]})

    return StreamingResponse(gen(), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no"})


@router.post("/video-upscale/jobs", dependencies=[Depends(require_local)])
async def upscale_create(video: UploadFile = File(...), model: str = Form(video_upscale.DEFAULT_MODEL)):
    if not video_upscale.is_installed():
        raise _error(video_upscale.UpscaleError("not_installed", "Install the upscaling engine first."), 409)
    try:
        job = video_upscale.new_job(model, video.filename or "video.mp4")
    except video_upscale.UpscaleError as exc:
        raise _error(exc, 409 if exc.code == "busy" else 400) from exc
    try:
        with open(job.input, "wb") as dst:
            while chunk := await video.read(_UPLOAD_CHUNK_BYTES):
                dst.write(chunk)
    except OSError as exc:
        video_upscale.discard_job(job)
        code = "disk_full" if getattr(exc, "errno", None) == 28 else "upload_failed"
        raise _error(video_upscale.UpscaleError(code, "The video could not be saved."), 507) from exc
    except BaseException:
        video_upscale.discard_job(job)
        raise
    video_upscale.start(job)
    return job.snapshot()


@router.get("/video-upscale/jobs/{job_id}")
def upscale_job(job_id: str):
    return _job_or_404(job_id).snapshot()


@router.post("/video-upscale/jobs/{job_id}/cancel")
def upscale_cancel(job_id: str):
    job = _job_or_404(job_id)
    video_upscale.cancel(job)
    return job.snapshot()


@router.get("/video-upscale/jobs/{job_id}/result")
def upscale_result(job_id: str):
    job = _job_or_404(job_id)
    path = job.result_path()
    if job.state != "done" or not path.is_file():
        raise HTTPException(status_code=404, detail="The upscaled video is not ready.")
    return FileResponse(str(path), media_type="video/mp4", filename=f"{job.name}-1080p.mp4")
