"""Music Studio AI Prompt: transcript analysis, provider gating and reply checks.

settings_store is in-memory and the LLM call is monkeypatched, so nothing here
touches the network.
"""

from __future__ import annotations

import asyncio
import json
import os
import sys
import types

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "backend"))

os.environ.setdefault("OMNIVOICE_MODEL", "test")
os.environ.setdefault("OMNIVOICE_DISABLE_FILE_LOG", "1")

GOOD = {
    "caption": "cinematic ambient, hopeful, warm piano, soft strings, slow build, airy mix",
    "bpm": 84,
    "key_scale": "d MIN",
    "time_signature": "4/4",
    "instrumental": True,
    "lyrics": "[Verse]\nshould be dropped",
    "vocal_language": "en",
    "rationale": "Calm talk that lifts at the end.",
}


@pytest.fixture
def store(monkeypatch, clean_llm_env):
    from services import settings_store as ss

    text: dict[str, str] = {}
    secrets: dict[str, str] = {}
    monkeypatch.setattr(ss, "get_text", lambda k, default=None: text.get(k, default))
    monkeypatch.setattr(ss, "set_text", lambda k, v: text.__setitem__(k, v))
    monkeypatch.setattr(ss, "get_secret", lambda n: secrets.get(n))
    monkeypatch.setattr(
        ss, "set_secret",
        lambda n, v: secrets.__setitem__(n, v) if v else secrets.pop(n, None))
    monkeypatch.setattr(ss, "list_secret_names", lambda: list(secrets))
    from core import prefs
    monkeypatch.setattr(prefs, "get", lambda key, default=None: text.get("pref." + key, default))
    return types.SimpleNamespace(text=text, secrets=secrets)


@pytest.fixture
def calls(monkeypatch):
    from services import llm_backend

    seen: list[dict] = []
    reply = {"text": json.dumps(GOOD)}

    def chat(self, *, system, user, timeout=None, temperature=None, reasoning_effort=None):
        seen.append({"provider": self._provider.id if self._provider else None,
                     "system": system, "user": user})
        return reply["text"]

    monkeypatch.setattr(llm_backend.OpenAICompatBackend, "chat", chat)
    return types.SimpleNamespace(seen=seen, reply=reply)


def _activate(store, pid="groq"):
    store.secrets[f"llm_key.{pid}"] = "test-key"
    store.text["llm.active_provider"] = pid


def _w():
    from services import music_prompt_writer
    return music_prompt_writer


def _lines(n=8, step=5.0, text="We open the doors at dawn and the city wakes up"):
    L = _w().Line
    return [L(i * step, i * step + 3.0, f"{text} {i}", f"S{i % 2}", "warm" if i == 0 else "") for i in range(n)]


# ── Analysis ──────────────────────────────────────────────────────────────────


def test_analysis_measures_length_pacing_and_cues():
    a = _w().analyse(_lines(), duration=60.0)
    assert a["duration"] == 60.0 and a["lines"] == 8 and a["speakers"] == 2
    assert 0 < a["speech_share"] < 1 and a["words_per_minute"] > 0
    assert len(a["sections"]) == 4
    # Speech only covers the first 38 s: the last quarter is silent.
    assert a["sections"][-1]["pace"] == "sparse" and a["sections"][-1]["lines"] == 0
    assert a["longest_pause"] >= 22 and a["pauses"] >= 1
    assert a["directions"] == ["warm"]


def test_analysis_drops_unusable_lines_and_needs_some_text():
    L = _w().Line
    bad = [L(5, 5, "zero length"), L(3, 1, "backwards"), L(0, 2, "   "), L(float("nan"), 2, "nan")]
    with pytest.raises(_w().PromptError) as err:
        _w().analyse(bad, 30)
    assert err.value.code == "no_transcript" and err.value.status == 422
    # The video length never shrinks below the last line.
    assert _w().analyse([L(0, 50, "hello")], duration=10)["duration"] == 50


def test_excerpt_samples_the_whole_video_in_order_within_the_limit():
    lines = _lines(n=400, step=1.0)
    out = _w().excerpt(lines, limit=600)
    rows = out.splitlines()
    assert len(out) <= 600 and len(rows) > 3
    stamps = [int(r[1:].split(":")[0]) * 60 + int(r.split(":")[1][:2]) for r in rows]
    assert stamps[0] == 0 and stamps[-1] >= 300 and stamps == sorted(stamps)


def test_track_length_follows_the_video_and_flags_longer_ones():
    from services import music

    assert _w().target_duration(95.4) == (95, False)
    assert _w().target_duration(3) == (music.MIN_SECONDS, False)
    assert _w().target_duration(900) == (music.MAX_SECONDS, True)


# ── Reply checks ──────────────────────────────────────────────────────────────


def test_reply_is_clamped_to_what_generate_accepts():
    out = _w().parse_reply("```json\n" + json.dumps(GOOD) + "\n```", instrumental=True, duration=60)
    assert out["caption"].startswith("cinematic ambient")
    assert out["bpm"] == 84 and out["key_scale"] == "D minor" and out["time_signature"] == "4"
    # Instrumental: lyrics and singing language are never taken from the model.
    assert out["lyrics"] == "" and out["vocal_language"] == "" and out["instrumental"] is True
    assert out["duration"] == 60

    wild = dict(GOOD, bpm=999, key_scale="H dorian", time_signature="7", caption=["lofi", "chill", 3],
                vocal_language="xx", lyrics="[Chorus]\nla la")
    out = _w().parse_reply(json.dumps(wild), instrumental=False, duration=30)
    assert out["bpm"] is None and out["key_scale"] == "" and out["time_signature"] == ""
    assert out["caption"] == "lofi, chill, 3"
    assert out["lyrics"] == "[Chorus]\nla la" and out["vocal_language"] == ""
    assert len(_w().parse_reply(json.dumps(dict(GOOD, caption="x" * 5000)),
                                instrumental=True, duration=30)["caption"]) == 1000


@pytest.mark.parametrize("reply", ["no json here", "[1, 2]", json.dumps(dict(GOOD, caption="  ")), "{" * 50_000],
                         ids=["prose", "list", "blank-caption", "oversized"])
def test_unusable_replies_are_refused(reply):
    with pytest.raises(_w().PromptError) as err:
        _w().parse_reply(reply, instrumental=True, duration=30)
    assert err.value.code == "bad_reply"


# ── Provider gating ───────────────────────────────────────────────────────────


def test_no_provider_never_calls(store, calls):
    assert _w().describe()["reason"] == "no_provider"
    with pytest.raises(_w().PromptError) as err:
        _w().write_prompt(_lines(), 40, "groq", "en")
    assert err.value.code == "no_provider" and err.value.status == 409
    assert calls.seen == []


def test_kill_switch_and_changed_provider_never_call(store, calls, monkeypatch):
    _activate(store)
    with pytest.raises(_w().PromptError) as err:
        _w().write_prompt(_lines(), 40, "openai", "en")
    assert err.value.code == "provider_changed"
    monkeypatch.setenv("OMNIVOICE_LLM_BACKEND", "off")
    with pytest.raises(_w().PromptError) as err:
        _w().write_prompt(_lines(), 40, "groq", "en")
    assert err.value.code == "disabled"
    assert calls.seen == []


def test_write_sends_the_brief_to_the_confirmed_provider(store, calls):
    _activate(store)
    out = _w().write_prompt(_lines(), 61.6, "groq", "vi", title="Morning", notes="no drums")
    assert [c["provider"] for c in calls.seen] == ["groq"]
    sent = calls.seen[0]
    assert "Video title: Morning" in sent["user"] and "no drums" in sent["user"]
    assert "frames were not analysed" in sent["user"] and '"sections"' in sent["user"]
    assert 'code "vi"' in sent["system"] and "INSTRUMENTAL" in sent["system"]
    assert out["suggestion"]["duration"] == 62 and out["duration_clamped"] is False
    assert out["rationale"] == GOOD["rationale"] and "rationale" not in out["suggestion"]
    assert out["analysis"]["lines"] == 8


def test_vocals_prompt_asks_for_tagged_lyrics(store, calls):
    _activate(store)
    calls.reply["text"] = json.dumps(dict(GOOD, instrumental=False, lyrics="[Verse]\nhi", vocal_language="vi"))
    out = _w().write_prompt(_lines(), 40, "groq", "en", instrumental=False)
    assert "HAS VOCALS" in calls.seen[0]["system"]
    assert out["suggestion"]["lyrics"] == "[Verse]\nhi" and out["suggestion"]["vocal_language"] == "vi"


def test_provider_failure_is_reported_without_details(store, calls, monkeypatch):
    from services import llm_backend

    _activate(store)

    def boom(self, **_kw):
        raise RuntimeError("secret upstream detail")

    monkeypatch.setattr(llm_backend.OpenAICompatBackend, "chat", boom)
    with pytest.raises(_w().PromptError) as err:
        _w().write_prompt(_lines(), 40, "groq", "en")
    assert err.value.code == "provider_failed" and err.value.status == 502


# ── Router ────────────────────────────────────────────────────────────────────


def _body(**extra):
    from api.routers import music as router

    seg = [{"start": i * 4, "end": i * 4 + 3, "text": f"line {i}", "speaker_id": "A"} for i in range(5)]
    return router.PromptWriterRequest(**{"segments": seg, "duration": 30, "provider_id": "groq", **extra})


def test_router_maps_refusals_to_codes(store, calls):
    from api.routers import music as router
    from fastapi import HTTPException

    with pytest.raises(HTTPException) as err:
        asyncio.run(router.music_prompt_write(_body()))
    assert err.value.status_code == 409 and err.value.detail == "prompt_writer:no_provider"
    with pytest.raises(HTTPException) as err:
        asyncio.run(router.music_prompt_write(_body(language="en; drop")))
    assert err.value.detail == "prompt_writer:language"


def test_router_returns_the_draft(store, calls):
    from api.routers import music as router

    _activate(store)
    info = asyncio.run(router.music_prompt_writer_info())
    assert info["provider_id"] == "groq" and info["ready"] is True
    out = asyncio.run(router.music_prompt_write(_body(language="vi")))
    assert out["suggestion"]["bpm"] == 84 and out["suggestion"]["duration"] == 30


def test_router_rejects_an_empty_transcript():
    from api.routers import music as router
    from pydantic import ValidationError

    with pytest.raises(ValidationError):
        router.PromptWriterRequest(segments=[], provider_id="groq")
