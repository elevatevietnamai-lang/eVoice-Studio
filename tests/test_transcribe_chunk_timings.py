"""
An ASR backend that answers with `chunks` only must still give `/transcribe`
its timings.

The backend contract (services/asr_backend.py) promises `chunks`;
`segments` is optional. The transformers Whisper pipeline — the engine left
when CTranslate2 cannot load, e.g. on a CUDA host without cuDNN 8 — returns
exactly `{"text", "chunks"}`. The route read `segments` alone, so it answered
with the right words, `segments: []` and `duration_s: 0`: the video editor's
captions and talking-head cut both failed with `no_speech` on speech that was
plainly there.
"""
import os

import pytest

os.environ.setdefault("OMNIVOICE_MODEL", "test")
os.environ.setdefault("OMNIVOICE_DISABLE_FILE_LOG", "1")

pytestmark = pytest.mark.usefixtures("asr_model_installed")

SENTENCE = "Morning Bean. Freshly roasted, every single day."

# What `pipeline(..., return_timestamps="word")` hands back: one chunk per
# word, and the last end left open.
WORD_CHUNKS = [
    {"text": " Morning", "timestamp": (0.0, 0.4)},
    {"text": " Bean.", "timestamp": (0.4, 0.9)},
    {"text": " Freshly", "timestamp": (1.1, 1.5)},
    {"text": " roasted,", "timestamp": (1.5, 1.9)},
    {"text": " every", "timestamp": (2.0, 2.2)},
    {"text": " single", "timestamp": (2.2, 2.5)},
    {"text": " day.", "timestamp": (2.5, None)},
]

# What `return_timestamps=True` hands back: one chunk per phrase.
PHRASE_CHUNKS = [
    {"text": " Morning Bean.", "timestamp": (0.0, 0.9)},
    {"text": " Freshly roasted, every single day.", "timestamp": (1.1, 2.9)},
]


def _backend(chunks):
    class _ChunksOnly:
        id = "chunks-only"

        def transcribe(self, _path, **_kw):
            return {"text": SENTENCE, "chunks": [dict(c) for c in chunks]}

    return _ChunksOnly


def _client(monkeypatch, backend):
    from fastapi.testclient import TestClient

    for name in ("get_capture_asr_backend", "get_active_asr_backend", "load_active_asr_backend"):
        monkeypatch.setattr(f"services.asr_backend.{name}", lambda **_k: backend())

    from main import app
    return TestClient(app, client=("127.0.0.1", 50000))


def _post(client, **data):
    return client.post(
        "/transcribe",
        files={"audio": ("a.wav", b"\x00" * 32000, "audio/wav")},
        data=data,
    )


@pytest.mark.parametrize("mode", ["fast", "accurate"])
def test_word_chunks_become_timed_phrases(monkeypatch, mode):
    body = _post(_client(monkeypatch, _backend(WORD_CHUNKS)), mode=mode).json()
    segments = body["segments"]
    assert segments, body
    assert " ".join(s["text"] for s in segments).split() == SENTENCE.split()
    assert all(s["start"] is not None and s["end"] is not None for s in segments)
    assert segments[0]["start"] == 0.0
    assert body["duration_s"] > 2.5


def test_word_chunks_keep_their_word_timings():
    from services.segmentation import result_segments

    segments = result_segments({"text": SENTENCE, "chunks": WORD_CHUNKS})
    words = [w for s in segments for w in s["words"]]
    assert [w["text"] for w in words] == SENTENCE.split()
    assert [w["start"] for w in words] == [c["timestamp"][0] for c in WORD_CHUNKS]
    # The open last end is closed rather than dropping the word.
    assert words[-1]["end"] > words[-1]["start"] == 2.5


def test_phrase_chunks_map_one_to_one(monkeypatch):
    body = _post(_client(monkeypatch, _backend(PHRASE_CHUNKS)), mode="accurate").json()
    assert [(s["start"], s["end"], s["text"]) for s in body["segments"]] == [
        (0.0, 0.9, "Morning Bean."),
        (1.1, 2.9, "Freshly roasted, every single day."),
    ]
    assert body["duration_s"] == 2.9


def test_backend_segments_still_win():
    from services.segmentation import result_segments

    given = [{"start": 0.0, "end": 1.0, "text": "kept"}]
    assert result_segments({"segments": given, "chunks": WORD_CHUNKS}) == given
    assert result_segments({"text": "no timing at all"}) == []
    assert result_segments(None) == []


def test_live_dictation_final_result_keeps_chunk_timings(monkeypatch):
    import asyncio

    from api.routers import capture_ws as cw

    monkeypatch.setattr(
        "services.asr_backend.get_capture_asr_backend",
        lambda **_k: _backend(PHRASE_CHUNKS)())

    async def _straight_through(_pool, run, **_kw):
        return run()

    monkeypatch.setattr("services.asr_backend.run_transcribe_guarded", _straight_through)

    result = asyncio.run(cw._transcribe_buffer_full([b"\x00" * 32000], pcm_sr=16000))
    assert [s["end"] for s in result["segments"]] == [0.9, 2.9]
    assert result["duration_s"] == 2.9
