"""Each trusted-endpoint caller reaches only its own routes."""

import pytest

from services.outbound_http import UnsafeEndpoint, _endpoint_path


def test_tts_callers_reach_only_tts():
    assert _endpoint_path("tts") == "/tts"
    for path in ("prompt", "view", "interrupt", "history/11111111-2222-3333-4444-555555555555"):
        with pytest.raises(UnsafeEndpoint):
            _endpoint_path(path)


def test_comfyui_reaches_its_job_routes_but_not_tts():
    for path in ("prompt", "view", "interrupt", "history/11111111-2222-3333-4444-555555555555"):
        assert _endpoint_path(path, "comfyui") == f"/{path}"
    for path in ("tts", "history/../etc", "upload/image"):
        with pytest.raises(UnsafeEndpoint):
            _endpoint_path(path, "comfyui")


def test_unknown_route_set_is_refused():
    with pytest.raises(UnsafeEndpoint):
        _endpoint_path("tts", "anything")
