"""Music Studio "AI Prompt": an LLM drafts an ACE-Step prompt that fits a video.

The page sends the transcript the user already has (the current dub, or a saved
dub project: speech recognition or imported subtitles) with its timing. This
module turns it into a short brief — length, how busy
the speech is per part of the video, pauses, speakers, delivery directions and
an evenly sampled excerpt — and asks the provider the user configured in
Settings → LLM Providers for a caption in ACE-Step's tag style, BPM, key, meter
and, only when asked for vocals, lyrics. Video frames are not analysed (there
is no local vision model), so pacing is estimated from speech timing.

Only the provider the page showed is called (the request names it and is
refused if the active one changed), nothing falls back elsewhere, and the
global LLM off switch stops it. The answer is untrusted: every field is checked
and clamped to what ``POST /music/generate`` accepts, and the length always
comes from the video, never from the model. Nothing is saved; the page shows the
draft for the user to edit before generating.
"""

from __future__ import annotations

import json
import math
import re
from collections.abc import Iterable
from dataclasses import dataclass
from itertools import pairwise
from typing import Any

from services import music
from services.llm_feature_provider import describe, resolve

__all__ = ["Line", "PromptError", "analyse", "describe", "parse_reply", "write_prompt"]

MAX_LINES = 4000
MAX_LINE_CHARS = 1000
MAX_TITLE = 200
MAX_NOTES = 1000
MAX_EXCERPT_CHARS = 3500
MAX_REPLY_CHARS = 40_000
MAX_CAPTION = 1000  # GenerateBody.prompt
MAX_LYRICS = 8000  # GenerateBody.lyrics
MAX_RATIONALE = 400
MAX_DIRECTIONS = 8
SECTIONS = 4
PAUSE_SECONDS = 2.0
DEFAULT_TIMEOUT = 120.0

_FENCE = re.compile(r"^```[a-zA-Z]*\s*|\s*```$")
_WORD = re.compile(r"\w+", re.UNICODE)


class PromptError(Exception):
    """A refusal the page shows as a localized line (``code`` is the key)."""

    def __init__(self, code: str, status: int):
        super().__init__(code)
        self.code = code
        self.status = status


@dataclass(frozen=True)
class Line:
    start: float
    end: float
    text: str
    speaker: str = ""
    direction: str = ""


def _clean(value: Any, limit: int) -> str:
    text = value if isinstance(value, str) else ""
    return " ".join(text.split())[:limit]


def _words(text: str) -> int:
    """Words; a long run of a script written without spaces counts about one word per two characters."""
    return sum(len(token) // 2 if len(token) > 12 else 1 for token in _WORD.findall(text))


def _pace(lines_per_minute: float, speech_share: float) -> str:
    if speech_share < 0.25:
        return "sparse"
    if lines_per_minute >= 14 or speech_share >= 0.8:
        return "busy"
    if lines_per_minute >= 7:
        return "steady"
    return "calm"


def usable_lines(lines: Iterable[Line]) -> list[Line]:
    """Lines with text and finite, ordered timing, sorted by start."""
    kept = []
    for line in lines:
        text = _clean(line.text, MAX_LINE_CHARS)
        try:
            start, end = float(line.start), float(line.end)
        except (TypeError, ValueError):
            continue
        if not text or not math.isfinite(start) or not math.isfinite(end) or start < 0 or end <= start:
            continue
        kept.append(Line(start, end, text, _clean(line.speaker, 64), _clean(line.direction, 120)))
    return sorted(kept, key=lambda line: line.start)


def analyse(lines: list[Line], duration: float | None) -> dict:
    """Pure: what the transcript says about the video's length, pacing and mood cues."""
    lines = usable_lines(lines)
    if not lines:
        raise PromptError("no_transcript", 422)
    last_end = max(line.end for line in lines)
    total = max(float(duration or 0.0), last_end)
    merged: list[list[float]] = []
    for line in lines:
        if merged and line.start <= merged[-1][1]:
            merged[-1][1] = max(merged[-1][1], line.end)
        else:
            merged.append([line.start, line.end])
    speech = sum(b - a for a, b in merged)
    gaps = [merged[0][0]] + [b[0] - a[1] for a, b in pairwise(merged)] + [total - merged[-1][1]]
    words = sum(_words(line.text) for line in lines)
    sections = []
    width = total / SECTIONS
    for index in range(SECTIONS):
        lo, hi = index * width, (index + 1) * width
        inside = [line for line in lines if lo <= line.start < hi or (index == SECTIONS - 1 and line.start >= hi)]
        covered = sum(max(0.0, min(b, hi) - max(a, lo)) for a, b in merged)
        share = covered / width if width else 0.0
        per_minute = len(inside) / (width / 60) if width else 0.0
        sections.append({"from": round(lo, 1), "to": round(hi, 1), "lines": len(inside),
                         "speech_share": round(share, 2), "pace": _pace(per_minute, share)})
    directions: list[str] = []
    for line in lines:
        if line.direction and line.direction.lower() not in (d.lower() for d in directions):
            directions.append(line.direction)
        if len(directions) >= MAX_DIRECTIONS:
            break
    return {
        "duration": round(total, 1),
        "lines": len(lines),
        "speakers": len({line.speaker for line in lines if line.speaker}) or 1,
        "speech_share": round(speech / total, 2) if total else 0.0,
        "words_per_minute": round(words / (speech / 60)) if speech else 0,
        "pauses": sum(1 for gap in gaps if gap >= PAUSE_SECONDS),
        "longest_pause": round(max(gaps), 1),
        "sections": sections,
        "directions": directions,
    }


def excerpt(lines: list[Line], limit: int = MAX_EXCERPT_CHARS) -> str:
    """Evenly spaced lines across the whole video, in order, within *limit* characters."""
    lines = usable_lines(lines)
    if not lines:
        return ""
    rows = [f"[{int(line.start // 60)}:{int(line.start % 60):02d}] {line.text}" for line in lines]
    if sum(len(row) + 1 for row in rows) <= limit:
        return "\n".join(rows)
    average = max(1, sum(len(row) + 1 for row in rows) // len(rows))
    count = max(1, min(len(rows), limit // average))
    picked = sorted({round(i * (len(rows) - 1) / max(1, count - 1)) for i in range(count)})
    out, used = [], 0
    for index in picked:
        row = rows[index][:limit]
        if used + len(row) + 1 > limit:
            break
        out.append(row)
        used += len(row) + 1
    return "\n".join(out)


def target_duration(seconds: float) -> tuple[float, bool]:
    """The track length for a video of *seconds*, and whether the video is longer than a track can be."""
    clamped = min(float(music.MAX_SECONDS), max(float(music.MIN_SECONDS), round(seconds)))
    return clamped, seconds > music.MAX_SECONDS


def system_prompt(language: str, instrumental: bool) -> str:
    vocals = (
        'The track is INSTRUMENTAL: set "instrumental" to true and "lyrics" to "". It plays under '
        "dialogue, so leave room for speech: no lead melody fighting the voice in busy parts."
        if instrumental
        else 'The track HAS VOCALS: set "instrumental" to false and write "lyrics" that fit the length, '
        "using ACE-Step section tags on their own lines ([Intro], [Verse], [Chorus], [Bridge], [Outro]); "
        'set "vocal_language" to the language the lyrics are sung in.'
    )
    return f"""You write the prompt for ACE-Step 1.5, a local music generator, so its music fits one video.

You get facts about the video: its length, how busy the speech is in each quarter (sparse, calm, steady, busy), pauses, speakers, delivery directions and an excerpt of what is said. Infer the genre, mood and energy the scenes need, and how the energy should move across the quarters.

Rules:
- "caption" is ACE-Step's tag style: one line of comma-separated English tags, most important first: genre and sub-genre, mood, main instruments, tempo feel, production or mix notes, and energy changes (for example "builds in the last quarter"). 6 to 20 tags, no sentences, no artist or song names, no copyrighted titles.
- "bpm" is an integer from 30 to 300 that fits the pacing.
- "key_scale" is a note and a mode, for example "D minor" or "F# major".
- "time_signature" is one of "2", "3", "4", "6" (beats per bar).
- {vocals}
- "rationale" is one or two short sentences, written in the language with code "{language}", saying why this music fits the video.

Answer with exactly one JSON object and nothing else:
{{"caption": "...", "bpm": 90, "key_scale": "A minor", "time_signature": "4", "instrumental": true, "lyrics": "", "vocal_language": "en", "rationale": "..."}}"""


def user_message(analysis: dict, lines: list[Line], title: str, notes: str) -> str:
    brief = {key: analysis[key] for key in ("duration", "lines", "speakers", "speech_share",
                                            "words_per_minute", "pauses", "longest_pause", "sections",
                                            "directions")}
    parts = []
    if title:
        parts.append(f"Video title: {title}")
    parts.append("Facts (seconds; pacing is estimated from speech timing, frames were not analysed):\n"
                 + json.dumps(brief, ensure_ascii=False))
    if notes:
        parts.append(f"What the user wants from the music: {notes}")
    parts.append("Transcript excerpt (timestamp, then what is said):\n" + excerpt(lines))
    return "\n\n".join(parts)


def parse_reply(reply: str, *, instrumental: bool, duration: float) -> dict:
    """The model's answer as form values ``POST /music/generate`` accepts, or ``bad_reply``."""
    if len(reply) > MAX_REPLY_CHARS:
        raise PromptError("bad_reply", 422)
    text = _FENCE.sub("", reply.strip())
    start, end = text.find("{"), text.rfind("}")
    if start < 0 or end <= start:
        raise PromptError("bad_reply", 422)
    try:
        data = json.loads(text[start : end + 1])
    except ValueError:
        raise PromptError("bad_reply", 422) from None
    if not isinstance(data, dict):
        raise PromptError("bad_reply", 422)
    raw_caption = data.get("caption")
    if isinstance(raw_caption, list):
        raw_caption = ", ".join(str(tag) for tag in raw_caption if isinstance(tag, (str, int, float)))
    caption = _clean(raw_caption, MAX_CAPTION).strip(" ,")
    if not caption:
        raise PromptError("bad_reply", 422)
    try:
        bpm: int | None = round(float(data.get("bpm")))
    except (TypeError, ValueError, OverflowError):
        bpm = None
    if bpm is not None and not 30 <= bpm <= 300:
        bpm = None
    try:
        key_scale = music.normalize_key_scale(_clean(data.get("key_scale"), 24))
    except ValueError:
        key_scale = ""
    meter = str(data.get("time_signature") or "").strip().split("/")[0]
    time_signature = meter if meter in music.TIME_SIGNATURES else ""
    lyrics = ""
    vocal_language = ""
    if not instrumental:
        raw_lyrics = data.get("lyrics") if isinstance(data.get("lyrics"), str) else ""
        lyrics = "\n".join(line.rstrip() for line in raw_lyrics.strip().splitlines())[:MAX_LYRICS]
        language = _clean(data.get("vocal_language"), 8).lower()
        vocal_language = language if language in music.VOCAL_LANGUAGES else ""
    return {
        "caption": caption,
        "lyrics": lyrics,
        "bpm": bpm,
        "key_scale": key_scale,
        "time_signature": time_signature,
        "duration": duration,
        "vocal_language": vocal_language,
        "instrumental": instrumental,
        "rationale": _clean(data.get("rationale"), MAX_RATIONALE),
    }


def write_prompt(lines: list[Line], duration: float | None, provider_id: str, language: str, *,
                 title: str = "", notes: str = "", instrumental: bool = True,
                 timeout: float = DEFAULT_TIMEOUT) -> dict:
    """Ask the confirmed provider for a music prompt. Blocking: run off the event loop."""
    if len(lines) > MAX_LINES:
        raise PromptError("too_long", 422)
    analysis = analyse(lines, duration)
    res = resolve()
    if not res.ready:
        raise PromptError(res.reason or "disabled", 409)
    if res.provider.id != provider_id:
        # The active provider changed after the page showed it: never send the
        # transcript somewhere the user did not see.
        raise PromptError("provider_changed", 409)
    track_seconds, clamped = target_duration(analysis["duration"])
    from services.llm_backend import OpenAICompatBackend

    backend = OpenAICompatBackend(provider=res.provider)
    try:
        reply = backend.chat(system=system_prompt(language, instrumental),
                             user=user_message(analysis, lines, _clean(title, MAX_TITLE), _clean(notes, MAX_NOTES)),
                             timeout=timeout, temperature=0.5)
    except Exception as exc:
        raise PromptError("provider_failed", 502) from exc
    suggestion = parse_reply(reply, instrumental=instrumental, duration=track_seconds)
    rationale = suggestion.pop("rationale")
    return {"suggestion": suggestion, "rationale": rationale, "analysis": analysis,
            "duration_clamped": clamped}
