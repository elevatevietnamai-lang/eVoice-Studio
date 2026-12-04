"""Video editor: projects saved on disk (``services.editor_projects``) and the
editing agent's LLM step (``services.editor_agent``).

Projects are the editor's own JSON; the backend stores them in the user's
data folder and never reads the timeline. Errors carry
``detail = "editor_project:<code>"`` so the editor can show a localized line.
"""

from __future__ import annotations

import asyncio
import json
import logging
import re
from typing import Optional

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field

from services import editor_projects as store

router = APIRouter()
logger = logging.getLogger("omnivoice.editor")

#: Room for the largest project plus the request around it.
_MAX_BODY = store.MAX_PROJECT_BYTES + 64 * 1024
#: The one-time import from browser storage carries every old project at once.
_MAX_IMPORT_BODY = 256 * 1024 * 1024


def _refuse(exc: store.ProjectError) -> HTTPException:
    return HTTPException(status_code=exc.status, detail=f"editor_project:{exc.code}")


async def _json_body(request: Request, limit: int) -> object:
    length = request.headers.get("content-length")
    if length and length.isdigit() and int(length) > limit:
        raise HTTPException(status_code=413, detail="editor_project:too_large")
    body = bytearray()
    async for chunk in request.stream():
        body.extend(chunk)
        if len(body) > limit:
            raise HTTPException(status_code=413, detail="editor_project:too_large")
    try:
        return json.loads(body.decode("utf-8"))
    except (UnicodeDecodeError, ValueError):
        raise HTTPException(status_code=422, detail="editor_project:bad_project") from None


@router.get("/editor/projects")
async def editor_projects() -> dict:
    """The project library: ``{version, current, projects: [summary]}``."""
    return await asyncio.to_thread(store.read_library)


@router.get("/editor/projects/{project_id}")
async def editor_project(project_id: str) -> dict:
    """One project: ``{id, project}``."""
    try:
        project = await asyncio.to_thread(store.get_project, project_id)
    except store.ProjectError as exc:
        raise _refuse(exc)
    return {"id": project_id, "project": project}


@router.put("/editor/projects/{project_id}")
async def editor_project_save(project_id: str, request: Request) -> dict:
    """Saves ``{project}`` under its id (created when new); returns the library."""
    body = await _json_body(request, _MAX_BODY)
    project = body.get("project") if isinstance(body, dict) else None
    try:
        return await asyncio.to_thread(store.save_project, project_id, project)
    except store.ProjectError as exc:
        raise _refuse(exc)


@router.post("/editor/projects/{project_id}/open")
async def editor_project_open(project_id: str) -> dict:
    """Makes a project the one the editor opens with; returns the library."""
    try:
        return await asyncio.to_thread(store.open_project, project_id)
    except store.ProjectError as exc:
        raise _refuse(exc)


@router.delete("/editor/projects/{project_id}")
async def editor_project_delete(project_id: str) -> dict:
    """Removes a project (its media stays); returns the library."""
    try:
        return await asyncio.to_thread(store.delete_project, project_id)
    except store.ProjectError as exc:
        raise _refuse(exc)


class _ImportEnvelope(BaseModel):
    model_config = ConfigDict(extra="ignore")
    projects: list = Field(default_factory=list, max_length=store.MAX_PROJECTS)
    current: Optional[str] = None


@router.post("/editor/projects/import")
async def editor_projects_import(request: Request) -> dict:
    """Copies projects in from the editor's old browser storage, once.

    Body ``{projects: [{id, project, summary}], current}``. Projects already on
    disk are skipped, never overwritten. Returns ``{library, imported,
    skipped, failed}``.
    """
    body = await _json_body(request, _MAX_IMPORT_BODY)
    try:
        envelope = _ImportEnvelope.model_validate(body if isinstance(body, dict) else {})
    except ValueError:
        raise HTTPException(status_code=422, detail="editor_project:bad_project") from None
    return await asyncio.to_thread(store.import_projects, envelope.projects, envelope.current)


# ── The editing agent (services.editor_agent) ─────────────────────────────────

_LANGUAGE_RE = re.compile(r"^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})?$")
_MAX_AGENT_BODY = 1024 * 1024


@router.get("/editor/agent")
async def editor_agent() -> dict:
    """Which LLM provider the Agent panel would send to, whether it runs on
    this machine, and the skills. Nothing is sent by this call."""
    from services import editor_agent as agent

    return await asyncio.to_thread(agent.describe)


@router.post("/editor/agent/step")
async def editor_agent_step(request: Request) -> dict:
    """One agent step with the provider the user confirmed.

    Body ``{provider_id, messages, tools, skill?, language?}``; returns
    ``{content, tool_calls: [{id, name, arguments}], protocol}``. The editor
    runs the calls and sends their results in the next step. Errors carry
    ``detail = "editor_agent:<code>"``.
    """
    from services import editor_agent as agent
    from services.promo_scene_writer import WriterError

    body = await _json_body(request, _MAX_AGENT_BODY)
    if not isinstance(body, dict) or not isinstance(body.get("provider_id"), str):
        raise HTTPException(status_code=422, detail="editor_agent:bad_request")
    language = body.get("language") if isinstance(body.get("language"), str) else "en"
    if not _LANGUAGE_RE.match(language):
        raise HTTPException(status_code=422, detail="editor_agent:bad_request")
    skill = body.get("skill") if isinstance(body.get("skill"), str) else None
    try:
        return await asyncio.to_thread(
            agent.step, body["provider_id"][:64], body.get("messages"), body.get("tools"), skill, language,
        )
    except WriterError as exc:
        # The request, the project and the reply stay out of the log.
        logger.info("editor agent refused: %s", exc.code)
        raise HTTPException(status_code=exc.status, detail=f"editor_agent:{exc.code}")
