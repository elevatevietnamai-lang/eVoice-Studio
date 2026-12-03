"""Per-line subtitle timing lint — the backend twin of ``lintSegments`` in
``electron/src/shared/utils/timeline.js``.

The editor lints live while the user edits; this copy lets an import, a
caption pick-up or an API/agent caller learn up front how many lines carry
timing problems ("sub nhảy"). Both read ``tests/fixtures/timing_lint/cases.json``
so their verdicts cannot drift apart. Advisory only: nothing is changed.
Whole-track drift needs speech onsets and stays in the editor.
"""

from __future__ import annotations

import math
import re
from typing import Iterable

from services import timing_rules
from services.dub_qc import _NO_SPACE_SCRIPT

_NO_SPACE_RE = re.compile(f"[{_NO_SPACE_SCRIPT}]")
_OUT_OF_RANGE_SLACK_S = 0.05
_OVERLAP_EPS = 1e-6


def reading_speed(text: str, seconds: float) -> tuple[float, int]:
    """(readable characters per second, the ceiling that applies to the text)."""
    chars = [c for c in str(text or "") if c.isalnum()]
    if not chars or not seconds > 0:
        return 0.0, timing_rules.LINT_MAX_CPS
    no_space = sum(1 for c in chars if _NO_SPACE_RE.match(c))
    limit = timing_rules.LINT_MAX_CPS_NO_SPACE if no_space * 2 > len(chars) else timing_rules.LINT_MAX_CPS
    return len(chars) / seconds, limit


def _overlapping_ids(segments: list[dict]) -> set[str]:
    flagged: set[str] = set()
    ordered = sorted(segments, key=lambda s: (s["start"], s["end"]))
    active: list[dict] = []
    for cur in ordered:
        active = [prev for prev in active if prev["end"] > cur["start"] + _OVERLAP_EPS]
        for prev in active:
            flagged.add(prev["id"])
            flagged.add(cur["id"])
        active.append(cur)
    return flagged


def lint_segments(segments: Iterable[dict], duration: float | None = None) -> dict[str, list[str]]:
    """Issue codes per segment id (only segments with issues appear)."""
    rows: list[dict] = []
    for index, seg in enumerate(segments or []):
        try:
            start, end = float(seg.get("start", 0.0)), float(seg.get("end", 0.0))
        except (TypeError, ValueError):
            continue
        rows.append({"id": str(seg.get("id", index)), "start": start, "end": end,
                     "text": seg.get("text") or "", "qc": seg.get("qc_measured_start")})
    issues: dict[str, list[str]] = {}

    def add(sid: str, code: str) -> None:
        issues.setdefault(sid, []).append(code)

    overlapping = _overlapping_ids(rows)
    limit_end = float(duration) if duration and duration > 0 else math.inf
    for row in rows:
        if row["id"] in overlapping:
            add(row["id"], "overlap")
        length = row["end"] - row["start"]
        if row["end"] > limit_end + _OUT_OF_RANGE_SLACK_S:
            add(row["id"], "out_of_range")
        if length < timing_rules.LINT_MIN_DUR_S:
            add(row["id"], "too_short")
        elif length > timing_rules.MAX_SEG_DUR_S:
            add(row["id"], "too_long")
        cps, ceiling = reading_speed(row["text"], length)
        if cps > ceiling:
            add(row["id"], "cps_high")
        qc = row["qc"]
        if isinstance(qc, (int, float)) and abs(qc - row["start"]) > timing_rules.LINT_QC_OFFSET_S:
            add(row["id"], "qc_offset")
    return issues


def timing_summary(segments: Iterable[dict], duration: float | None = None) -> dict:
    """``{"lines": n, "by_code": {code: n}}`` — n lines with at least one issue."""
    issues = lint_segments(segments, duration)
    by_code: dict[str, int] = {}
    for codes in issues.values():
        for code in codes:
            by_code[code] = by_code.get(code, 0) + 1
    return {"lines": len(issues), "by_code": by_code}
