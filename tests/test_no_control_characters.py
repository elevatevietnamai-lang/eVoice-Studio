"""No stray control characters in tracked source files.

A regex written through a shell heredoc or a Python string can lose its
backslash: `\\b` (word boundary) becomes a literal backspace (U+0008). The file
still parses and the test still passes, but the pattern never matches anything,
so the guard it encodes is silently off. Two renderer guards shipped like that
(`segmented.test.ts` "never hand-builds a segmented frame" and
`nav-style.test.ts` "no uppercase"), found 2026-12-05. This fails on any C0
control character other than tab, newline, carriage return and form feed in a
tracked text source.
"""
import re
import subprocess
from pathlib import Path

_ROOT = Path(__file__).resolve().parents[1]
_SUFFIXES = {
    ".py", ".ts", ".tsx", ".js", ".mjs", ".cjs", ".json", ".md", ".css",
    ".html", ".yml", ".yaml", ".toml", ".sh", ".ps1", ".rs", ".swift", ".kt",
}
# C0 controls except \t \n \f \r, plus DEL.
_CONTROL = re.compile(r"[\x00-\x08\x0b\x0e-\x1f\x7f]")


def _tracked_sources():
    out = subprocess.run(
        ["git", "-C", str(_ROOT), "ls-files", "-z"],
        capture_output=True, text=True, check=True,
    ).stdout
    return [p for p in out.split("\0") if p and Path(p).suffix in _SUFFIXES]


def test_no_control_characters_in_sources():
    offenders = []
    for rel in _tracked_sources():
        try:
            text = (_ROOT / rel).read_text(encoding="utf-8")
        except (UnicodeDecodeError, OSError):
            continue
        for i, line in enumerate(text.splitlines(), 1):
            match = _CONTROL.search(line)
            if match:
                offenders.append(f"{rel}:{i}: U+{ord(match.group()):04X}")
    assert not offenders, "Control characters found (a lost backslash?):\n  " + "\n  ".join(offenders)
