"""Backend timing lint matches the editor's verdicts on the shared fixture."""
import json
from pathlib import Path

import pytest

from services.timing_lint import lint_segments, timing_summary

CASES = json.loads(
    (Path(__file__).parent / "fixtures" / "timing_lint" / "cases.json").read_text(encoding="utf-8")
)


@pytest.mark.parametrize("case", CASES, ids=[c["name"] for c in CASES])
def test_shared_cases(case):
    assert lint_segments(case["segments"], case["duration"]) == case["expected"]


def test_summary_counts_lines_and_codes():
    case = next(c for c in CASES if c["name"].startswith("overlap"))
    assert timing_summary(case["segments"], case["duration"]) == {
        "lines": 4,
        "by_code": {"overlap": 2, "too_short": 1, "too_long": 1, "out_of_range": 1},
    }


def test_tolerates_bad_rows_and_missing_ids():
    rows = [{"start": "x", "end": 1}, {"start": 0, "end": 0.2, "text": "a"}]
    assert lint_segments(rows) == {"1": ["too_short"]}
    assert timing_summary([]) == {"lines": 0, "by_code": {}}
