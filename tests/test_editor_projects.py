"""Video editor projects on disk: atomic saves, ids kept inside the folder, and
the one-time import from browser storage that never overwrites."""
from __future__ import annotations

import json
import os
import sys

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "backend"))

os.environ.setdefault("OMNIVOICE_MODEL", "test")
os.environ.setdefault("OMNIVOICE_DISABLE_FILE_LOG", "1")


def _project(name="Clip", seconds=0):
    elements = []
    if seconds:
        elements.append({"id": "a", "type": "image", "startTime": 0, "duration": seconds * 120000})
    return {
        "version": 1,
        "name": name,
        "shape": "vertical",
        "fps": 30,
        "background": "#000000",
        "tracks": {"main": {"id": "main", "type": "video", "elements": elements}, "overlay": [], "audio": []},
        "media": [],
    }


@pytest.fixture()
def store(tmp_path, monkeypatch):
    from core import config

    monkeypatch.setattr(config, "DATA_DIR", str(tmp_path))
    from services import editor_projects

    return editor_projects


@pytest.fixture()
def client(tmp_path, monkeypatch):
    from core import config

    monkeypatch.setattr(config, "DATA_DIR", str(tmp_path))
    from fastapi.testclient import TestClient
    from main import app

    with TestClient(app, client=("127.0.0.1", 50000)) as c:
        yield c


class TestStore:
    def test_save_then_read_back(self, store, tmp_path):
        library = store.save_project("p1", _project("Ad"), now=10)
        assert [item["name"] for item in library["projects"]] == ["Ad"]
        assert store.get_project("p1")["name"] == "Ad"
        assert os.path.isfile(tmp_path / "editor_projects" / "projects" / "p1.json")
        # No temp files are left next to the project or the index.
        assert sorted(os.listdir(tmp_path / "editor_projects")) == ["index.json", "projects"]
        assert os.listdir(tmp_path / "editor_projects" / "projects") == ["p1.json"]

    def test_resave_keeps_created_and_opened(self, store):
        store.save_project("p1", _project(), now=10)
        store.open_project("p1", now=20)
        library = store.save_project("p1", _project("New"), now=30)
        (item,) = library["projects"]
        assert (item["createdAt"], item["openedAt"], item["updatedAt"], item["name"]) == (10, 20, 30, "New")
        assert library["current"] == "p1"

    @pytest.mark.parametrize("bad", ["../escape", "a/b", "", "x" * 65, "..", "a.b", "CON", "nul", "Com1", "lpt9"])
    def test_ids_stay_inside_the_folder(self, store, bad):
        with pytest.raises(store.ProjectError) as caught:
            store.save_project(bad, _project())
        assert caught.value.code == "bad_id"

    def test_a_project_named_index_never_touches_the_library(self, store):
        store.save_project("p1", _project("Keep me"), now=1)
        store.save_project("index", _project("Named index"), now=2)
        library = store.delete_project("index")
        assert [item["id"] for item in library["projects"]] == ["p1"]
        assert store.read_library()["projects"][0]["name"] == "Keep me"

    @pytest.mark.parametrize("bad", [None, [], {"version": 2, "tracks": {"main": {}}}, {"version": 1}])
    def test_only_editor_projects_are_saved(self, store, bad):
        with pytest.raises(store.ProjectError) as caught:
            store.save_project("p1", bad)
        assert caught.value.code == "bad_project"

    def test_delete_picks_the_most_recent_as_current(self, store):
        store.save_project("old", _project(), now=1)
        store.save_project("new", _project(), now=2)
        store.open_project("new", now=3)
        library = store.delete_project("new")
        assert library["current"] == "old"
        with pytest.raises(store.ProjectError):
            store.get_project("new")

    def test_index_drops_entries_whose_file_is_gone(self, store, tmp_path):
        store.save_project("p1", _project(), now=1)
        os.remove(tmp_path / "editor_projects" / "projects" / "p1.json")
        assert store.read_library()["projects"] == []

    def test_a_ten_minute_project_round_trips(self, store):
        long = _project("Long", seconds=600)
        store.save_project("long", long)
        assert store.get_project("long") == long


class TestImport:
    def test_imports_once_and_never_overwrites(self, store):
        store.save_project("kept", _project("On disk"), now=1)
        result = store.import_projects(
            [
                {"id": "kept", "project": _project("From browser")},
                {"id": "fresh", "project": _project("Fresh"), "summary": {"id": "fresh", "updatedAt": 5, "createdAt": 4}},
                {"id": "broken", "project": {"version": 9}},
                {"id": "../evil", "project": _project()},
            ],
            current="fresh",
        )
        assert result["imported"] == ["fresh"]
        assert result["skipped"] == ["kept"]
        assert result["failed"] == ["broken", "../evil"]
        assert store.get_project("kept")["name"] == "On disk"
        fresh = next(item for item in result["library"]["projects"] if item["id"] == "fresh")
        assert (fresh["createdAt"], fresh["updatedAt"]) == (4, 5)
        # Nothing was current on disk yet, so the browser's current one opens.
        assert result["library"]["current"] == "fresh"

    def test_import_again_is_a_no_op(self, store):
        entries = [{"id": "a", "project": _project("A")}]
        store.import_projects(entries)
        again = store.import_projects(entries)
        assert again["imported"] == [] and again["skipped"] == ["a"]


class TestRoutes:
    def test_crud(self, client):
        assert client.get("/editor/projects").json() == {"version": 1, "current": None, "projects": []}
        saved = client.put("/editor/projects/p1", json={"project": _project("Ad")})
        assert saved.status_code == 200, saved.text
        assert client.get("/editor/projects/p1").json()["project"]["name"] == "Ad"
        assert client.post("/editor/projects/p1/open").json()["current"] == "p1"
        assert client.delete("/editor/projects/p1").json()["projects"] == []
        assert client.get("/editor/projects/p1").json()["detail"] == "editor_project:not_found"

    def test_bad_body_is_refused(self, client):
        response = client.put("/editor/projects/p1", content=b"not json", headers={"Content-Type": "application/json"})
        assert response.status_code == 422
        assert response.json()["detail"] == "editor_project:bad_project"

    def test_oversized_body_is_refused(self, client, store, monkeypatch):
        from api.routers import editor

        monkeypatch.setattr(editor, "_MAX_BODY", 100)
        response = client.put("/editor/projects/p1", content=json.dumps({"project": _project("x" * 200)}))
        assert response.status_code == 413

    def test_import_route(self, client):
        response = client.post(
            "/editor/projects/import",
            json={"projects": [{"id": "a", "project": _project("A")}], "current": "a"},
        )
        assert response.json()["imported"] == ["a"]
        assert response.json()["library"]["current"] == "a"
