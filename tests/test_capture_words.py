"""``/transcribe`` hands back per-word timings only when asked (``words=1``),
for the video editor's talking-head cut; other callers keep the same shape."""
import os

import pytest

os.environ.setdefault("OMNIVOICE_MODEL", "test")
os.environ.setdefault("OMNIVOICE_DISABLE_FILE_LOG", "1")

pytestmark = pytest.mark.usefixtures("asr_model_installed")


class _WordBackend:
    id = "worded"

    def transcribe(self, _path, **_kw):
        return {
            "text": "hello um world",
            "segments": [{
                "start": 0.0, "end": 2.0, "text": "hello um world",
                "words": [
                    {"word": " hello", "start": 0.1, "end": 0.5},
                    {"word": "um", "start": 0.6, "end": None},
                    {"word": "world", "start": 1.2, "end": 1.7},
                ],
            }],
            "language": "en",
        }


def _post(monkeypatch, **data):
    from fastapi.testclient import TestClient

    for name in ("get_capture_asr_backend", "get_active_asr_backend", "load_active_asr_backend"):
        monkeypatch.setattr(f"services.asr_backend.{name}", lambda **_k: _WordBackend())
    from main import app

    client = TestClient(app, client=("127.0.0.1", 50000))
    return client.post("/transcribe", files={"audio": ("a.wav", b"\x00" * 32000, "audio/wav")}, data=data)


def test_words_only_when_asked(monkeypatch):
    plain = _post(monkeypatch, mode="accurate")
    assert plain.status_code == 200, plain.text
    assert "words" not in plain.json()["segments"][0]
    worded = _post(monkeypatch, mode="accurate", words="1").json()["segments"][0]
    # The untimed word is left out; text is trimmed.
    assert worded["words"] == [
        {"word": "hello", "start": 0.1, "end": 0.5},
        {"word": "world", "start": 1.2, "end": 1.7},
    ]
