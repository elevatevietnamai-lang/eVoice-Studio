"""Video editor projects on disk.

Every project is its own JSON file in
``DATA_DIR/editor_projects/projects/<id>.json`` and
``DATA_DIR/editor_projects/index.json`` lists them with what the project library shows (name,
format, when it was created, saved and last opened) plus the project the
editor opens with. The project body is the editor's own format; this module
only checks that it is one (an object with ``version: 1`` and a main track)
and never interprets the timeline.

Files are written atomically (a sibling temp file, then ``os.replace``), so a
crash mid-save leaves the previous version, never half a file. Ids are
validated and every path is resolved back inside the folder.

The first desktop releases kept projects in the renderer's ``localStorage``;
``import_projects`` copies those in once. It never overwrites a project that
is already on disk, so running the import again (or from a second window)
loses nothing.
"""

from __future__ import annotations

import json
import os
import re
import tempfile
import threading
import time
from typing import Any, Optional

#: A saved project may be this large (captions and keyframes are small; media
#: lives in ``promo_media`` and is referenced by id).
MAX_PROJECT_BYTES = 16 * 1024 * 1024
MAX_PROJECTS = 2000
MAX_NAME = 200
SHAPES = ("vertical", "square", "landscape")
_ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9-]{0,63}$")
_INDEX = "index.json"
#: Project files live one level down, so no project id can name the index (or
#: anything else the library keeps next to it).
_PROJECTS_SUBDIR = "projects"
#: Device names Windows reserves in every folder, with or without an extension.
_RESERVED = frozenset(
    ["con", "prn", "aux", "nul", "conin$", "conout$"]
    + [f"com{n}" for n in "123456789"]
    + [f"lpt{n}" for n in "123456789"]
)
_lock = threading.RLock()


class ProjectError(Exception):
    """A refusal with an HTTP status and a stable code for the UI."""

    def __init__(self, code: str, status: int):
        super().__init__(code)
        self.code = code
        self.status = status


def projects_dir() -> str:
    from core.config import DATA_DIR

    path = os.path.join(DATA_DIR, "editor_projects")
    os.makedirs(path, exist_ok=True)
    return path


def valid_id(project_id: Any) -> bool:
    return (
        isinstance(project_id, str)
        and bool(_ID_RE.match(project_id))
        and project_id.lower() not in _RESERVED
    )


def _files_dir() -> str:
    path = os.path.join(projects_dir(), _PROJECTS_SUBDIR)
    os.makedirs(path, exist_ok=True)
    return path


def _path(project_id: str) -> str:
    if not valid_id(project_id):
        raise ProjectError("bad_id", 422)
    root = os.path.realpath(_files_dir())
    path = os.path.realpath(os.path.join(root, f"{project_id}.json"))
    if os.path.commonpath([root, path]) != root:
        raise ProjectError("bad_id", 422)
    return path


def _write_json(path: str, data: Any) -> None:
    folder = os.path.dirname(path)
    fd, tmp = tempfile.mkstemp(prefix=".tmp-", suffix=".json", dir=folder)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as out:
            json.dump(data, out, ensure_ascii=False, separators=(",", ":"))
            out.flush()
            os.fsync(out.fileno())
        os.replace(tmp, path)
    except BaseException:
        try:
            os.remove(tmp)
        except OSError:
            pass
        raise


def check_project(project: Any) -> dict:
    """The project when it is one the editor reads, else ``bad_project``."""
    if not isinstance(project, dict) or project.get("version") != 1:
        raise ProjectError("bad_project", 422)
    tracks = project.get("tracks")
    if not isinstance(tracks, dict) or not isinstance(tracks.get("main"), dict):
        raise ProjectError("bad_project", 422)
    size = len(json.dumps(project, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))
    if size > MAX_PROJECT_BYTES:
        raise ProjectError("too_large", 413)
    return project


def _summary(project_id: str, project: dict, now: int, known: Optional[dict] = None) -> dict:
    name = project.get("name") if isinstance(project.get("name"), str) else ""
    shape = project.get("shape") if project.get("shape") in SHAPES else "vertical"
    created = known.get("createdAt") if known else None
    opened = known.get("openedAt") if known else None
    return {
        "id": project_id,
        "name": name[:MAX_NAME],
        "shape": shape,
        "createdAt": created if isinstance(created, int) else now,
        "updatedAt": now,
        "openedAt": opened if isinstance(opened, int) else now,
    }


def _clean_summary(item: Any) -> Optional[dict]:
    if not isinstance(item, dict) or not valid_id(item.get("id")):
        return None
    now = int(time.time() * 1000)
    stamps = {}
    for key in ("createdAt", "updatedAt", "openedAt"):
        value = item.get(key)
        stamps[key] = int(value) if isinstance(value, (int, float)) and value == value else now
    name = item.get("name") if isinstance(item.get("name"), str) else ""
    return {
        "id": item["id"],
        "name": name[:MAX_NAME],
        "shape": item.get("shape") if item.get("shape") in SHAPES else "vertical",
        **stamps,
    }


def read_library() -> dict:
    """The index; projects whose file is gone are left out."""
    with _lock:
        path = os.path.join(projects_dir(), _INDEX)
        try:
            with open(path, encoding="utf-8") as src:
                saved = json.load(src)
        except (OSError, ValueError):
            saved = {}
        projects = []
        seen = set()
        for item in saved.get("projects", []) if isinstance(saved, dict) else []:
            clean = _clean_summary(item)
            if clean and clean["id"] not in seen and os.path.isfile(_path(clean["id"])):
                seen.add(clean["id"])
                projects.append(clean)
        current = saved.get("current") if isinstance(saved, dict) else None
        return {
            "version": 1,
            "current": current if current in seen else None,
            "projects": projects,
        }


def _write_library(library: dict) -> None:
    _write_json(os.path.join(projects_dir(), _INDEX), library)


def get_project(project_id: str) -> dict:
    path = _path(project_id)
    with _lock:
        try:
            with open(path, encoding="utf-8") as src:
                return check_project(json.load(src))
        except FileNotFoundError:
            raise ProjectError("not_found", 404) from None
        except (OSError, ValueError):
            raise ProjectError("unreadable", 500) from None


def save_project(project_id: str, project: Any, now: Optional[int] = None) -> dict:
    """Writes one project and refreshes its entry; returns the library."""
    project = check_project(project)
    path = _path(project_id)
    now = int(time.time() * 1000) if now is None else now
    with _lock:
        library = read_library()
        known = next((item for item in library["projects"] if item["id"] == project_id), None)
        if known is None and len(library["projects"]) >= MAX_PROJECTS:
            raise ProjectError("too_many", 409)
        _write_json(path, project)
        summary = _summary(project_id, project, now, known)
        library["projects"] = (
            [summary if item["id"] == project_id else item for item in library["projects"]]
            if known
            else [*library["projects"], summary]
        )
        _write_library(library)
        return library


def open_project(project_id: str, now: Optional[int] = None) -> dict:
    """Marks a project as the one the editor opens with; returns the library."""
    _path(project_id)
    now = int(time.time() * 1000) if now is None else now
    with _lock:
        library = read_library()
        if not any(item["id"] == project_id for item in library["projects"]):
            raise ProjectError("not_found", 404)
        library["current"] = project_id
        library["projects"] = [
            {**item, "openedAt": now} if item["id"] == project_id else item for item in library["projects"]
        ]
        _write_library(library)
        return library


def delete_project(project_id: str) -> dict:
    """Removes a project. Its media stays: other projects may use the same files."""
    path = _path(project_id)
    with _lock:
        library = read_library()
        try:
            os.remove(path)
        except FileNotFoundError:
            pass
        projects = [item for item in library["projects"] if item["id"] != project_id]
        current = library["current"]
        if current == project_id:
            recent = sorted(projects, key=lambda item: (item["openedAt"], item["updatedAt"]), reverse=True)
            current = recent[0]["id"] if recent else None
        library = {"version": 1, "current": current, "projects": projects}
        _write_library(library)
        return library


def import_projects(entries: list, current: Optional[str] = None) -> dict:
    """Copies projects in from the old browser storage.

    A project whose id is already on disk is skipped, never overwritten. An
    entry that is not a project is reported as failed and the rest go on.
    ``current`` becomes the project the editor opens with when nothing on disk
    was current yet.
    """
    imported: list[str] = []
    skipped: list[str] = []
    failed: list[str] = []
    now = int(time.time() * 1000)
    with _lock:
        library = read_library()
        on_disk = {item["id"] for item in library["projects"]}
        for entry in entries:
            project_id = entry.get("id") if isinstance(entry, dict) else None
            if not valid_id(project_id):
                failed.append(str(project_id)[:64])
                continue
            if project_id in on_disk or os.path.isfile(_path(project_id)):
                skipped.append(project_id)
                continue
            try:
                project = check_project(entry.get("project"))
            except ProjectError:
                failed.append(project_id)
                continue
            if len(library["projects"]) >= MAX_PROJECTS:
                failed.append(project_id)
                continue
            _write_json(_path(project_id), project)
            known = _clean_summary(entry.get("summary")) if isinstance(entry.get("summary"), dict) else None
            summary = _summary(project_id, project, now, known)
            if known:
                summary["updatedAt"] = known["updatedAt"]
            library["projects"].append(summary)
            on_disk.add(project_id)
            imported.append(project_id)
        if library["current"] is None and current in on_disk:
            library["current"] = current
        _write_library(library)
    return {"library": library, "imported": imported, "skipped": skipped, "failed": failed}
