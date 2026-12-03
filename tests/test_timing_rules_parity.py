"""The editor's timing lint (electron/src/shared/utils/timeline.js) and the
backend thresholds (services/timing_rules.py) must agree, or the timeline
would flag lines the pipeline considers fine — or the reverse."""
import re
from pathlib import Path

from services import onset_align, segmentation, timing_rules

TIMELINE_JS = Path(__file__).resolve().parents[1] / "electron/src/shared/utils/timeline.js"

PAIRS = {
    "MIN_SEG_DUR": "MIN_SEG_DUR_S",
    "LINT_MIN_DUR": "LINT_MIN_DUR_S",
    "LINT_MAX_DUR": "MAX_SEG_DUR_S",
    "LINT_MAX_CPS": "LINT_MAX_CPS",
    "LINT_MAX_CPS_NO_SPACE": "LINT_MAX_CPS_NO_SPACE",
    "LINT_QC_OFFSET": "LINT_QC_OFFSET_S",
    "DRIFT_MIN_PAIRS": "DRIFT_MIN_PAIRS",
    "DRIFT_MIN_MATCHED": "DRIFT_MIN_MATCHED",
    "DRIFT_OFFSET_MIN": "DRIFT_OFFSET_MIN_S",
    "DRIFT_SCALE_TOL": "DRIFT_SCALE_TOL",
    "DRIFT_MAX_RESIDUAL": "DRIFT_MAX_RESIDUAL_S",
}


def _js_constants() -> dict[str, float]:
    source = TIMELINE_JS.read_text(encoding="utf-8")
    return {
        name: float(value)
        for name, value in re.findall(r"^export const ([A-Z_]+) = ([0-9.]+);", source, re.MULTILINE)
    }


def test_editor_lint_thresholds_match_backend():
    js = _js_constants()
    for js_name, py_name in PAIRS.items():
        assert js_name in js, f"{js_name} missing from timeline.js"
        assert js[js_name] == float(getattr(timing_rules, py_name)), (js_name, py_name)


def test_pipeline_reads_the_shared_thresholds():
    assert onset_align.MIN_SEG_DUR_S == timing_rules.MIN_SEG_DUR_S
    assert segmentation.MAX_DUR == timing_rules.MAX_SEG_DUR_S
