"""No colour emoji in what the Electron app shows.

Emoji left over from the original project (a green ✅ in the notifications popup, 🎙️ before voice
presets, 🎬 before batch stages) drew in the OS emoji font instead of the app's icons and colours.
Icons come from lucide in the component; strings and labels carry text only.

Checked: the renderer's locale catalogs, the renderer's own sources, and every shared module the
renderer imports (followed through `@shared/`, `@/` and relative imports). Comments are skipped.
Music signs (♩ ♪ ♫ ♬ ♭ ♮ ♯) are text glyphs, not emoji, and stay allowed.
"""

from __future__ import annotations

import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "electron" / "src"
RENDERER = SRC / "renderer" / "src"
SHARED = SRC / "shared"
LOCALES = RENDERER / "i18n" / "locales"

EMOJI = re.compile("[\U0001f300-\U0001faff☀-♨♰-➿⭐⭕️]")
CODE_SUFFIXES = {".ts", ".tsx", ".js", ".jsx"}
IMPORT = re.compile(r"""(?:\bfrom|\bimport)\s*\(?\s*['"]([^'"]+)['"]""")
RESOLVE_SUFFIXES = ("", ".ts", ".tsx", ".js", ".jsx", "/index.ts", "/index.tsx", "/index.js", "/index.jsx")


def _is_source(path: Path) -> bool:
    return (
        path.suffix in CODE_SUFFIXES
        and ".test." not in path.name
        and "vendor" not in path.parts
        and "__tests__" not in path.parts
    )


def _resolve(importer: Path, spec: str) -> Path | None:
    spec = spec.split("?")[0]
    if spec.startswith("@shared/"):
        base = SHARED / spec[len("@shared/") :]
    elif spec.startswith("@/"):
        base = RENDERER / spec[2:]
    elif spec.startswith("."):
        base = importer.parent / spec
    else:
        return None
    for suffix in RESOLVE_SUFFIXES:
        candidate = Path(f"{base}{suffix}")
        if candidate.is_file():
            return candidate.resolve()
    return None


def _shown_sources() -> list[Path]:
    seen: set[Path] = set()
    stack = [p.resolve() for p in RENDERER.rglob("*") if _is_source(p)]
    while stack:
        path = stack.pop()
        if path in seen:
            continue
        seen.add(path)
        for match in IMPORT.finditer(path.read_text(encoding="utf-8", errors="ignore")):
            target = _resolve(path, match.group(1))
            if target and _is_source(target):
                stack.append(target)
    return sorted(seen)


def _strings(node, key=""):
    if isinstance(node, dict):
        for k, v in node.items():
            yield from _strings(v, f"{key}.{k}" if key else k)
    elif isinstance(node, str):
        yield key, node


def test_locale_catalogs_carry_no_emoji():
    catalogs = sorted(LOCALES.glob("*.json"))
    assert len(catalogs) >= 20
    hits = [
        f"{catalog.name}: {key} = {value!r}"
        for catalog in catalogs
        for key, value in _strings(json.loads(catalog.read_text(encoding="utf-8")))
        if EMOJI.search(value)
    ]
    assert not hits, "Emoji in UI strings (use a lucide icon in the component):\n" + "\n".join(hits)


def test_renderer_and_the_shared_code_it_uses_carry_no_emoji():
    sources = _shown_sources()
    assert any(SHARED in p.parents for p in sources), "import walk found no shared modules"
    hits = []
    for path in sources:
        in_block_comment = False
        for number, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
            text = line.strip()
            if in_block_comment:
                in_block_comment = "*/" not in text
                continue
            if text.startswith("/*"):
                in_block_comment = "*/" not in text
                continue
            if text.startswith(("//", "*", "{/*")):
                continue
            code = text.split(" // ")[0]
            if EMOJI.search(code):
                hits.append(f"{path.relative_to(ROOT).as_posix()}:{number}: {text[:100]}")
    assert not hits, "Emoji in UI code (use a lucide icon instead):\n" + "\n".join(hits)
