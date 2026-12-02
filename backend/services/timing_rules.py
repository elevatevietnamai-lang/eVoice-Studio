"""Subtitle timing thresholds shared by segmentation, onset alignment and the
editor's timing lint ("sub nhảy" detection).

One source of truth: ``electron/src/shared/utils/timeline.js`` mirrors the
editor-facing values and ``tests/test_timing_rules_parity.py`` fails when the
two disagree.
"""

# Shortest slot a line may be edited or snapped down to.
MIN_SEG_DUR_S = 0.30
# Longest line segmentation keeps whole; the lint flags anything longer.
MAX_SEG_DUR_S = 9.0

# Timing lint (advisory only — nothing is changed automatically).
LINT_MIN_DUR_S = 0.7          # shorter lines are hard to read or voice
LINT_MAX_CPS = 20             # readable characters per second, spaced scripts
LINT_MAX_CPS_NO_SPACE = 11    # CJK, kana, Thai, Lao, Myanmar, Khmer
LINT_QC_OFFSET_S = 0.5        # dubbed speech measured this far from the cue start

# Whole-track drift (constant offset or frame-rate scale).
DRIFT_MIN_PAIRS = 6
DRIFT_MIN_MATCHED = 0.4
DRIFT_OFFSET_MIN_S = 0.3
DRIFT_SCALE_TOL = 0.002
DRIFT_MAX_RESIDUAL_S = 0.25
