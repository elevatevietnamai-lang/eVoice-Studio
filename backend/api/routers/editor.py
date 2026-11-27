"""Video editor: projects saved on disk (``services.editor_projects``).

Projects are the editor's own JSON; the backend stores them in the user's
data folder and never reads the timeline. Errors carry
``detail = "editor_project:<code>"`` so the editor can show a localized line.
"""

from __future__ import annotations

import asyncio
import json
from typing import Optional

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field

from services import editor_projects as store

router = APIRouter()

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
