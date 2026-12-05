#!/usr/bin/env python
"""Bulk-translate renderer locale strings with the Antigravity CLI (`agy`), review them, then apply.

The renderer catalogs (electron/src/renderer/src/i18n/locales/*.json) fall back to English for
strings nobody translated yet. This script finds, for each non-English locale, the keys that

  * are still identical to English in that locale, and
  * were genuinely translated in vi.json (so brand names, units and key combos that stay
    English everywhere are left alone),

and runs three separate, resumable steps. Nothing touches a locale file until `apply`:

  translate  agy --model <translator>  -> <staging>/<locale>.translated.json
  review     agy --model <reviewer>    -> <staging>/<locale>.reviewed.json   (ok / fix per key)
  apply      validated result          -> locales/<locale>.json

Every model answer is validated before it is kept: same keys, same {{placeholders}}, no empty
text, no leaked markup. Strings that fail are retried once, then reported and skipped.

    uv run python scripts/i18n_translate_agy.py plan
    uv run python scripts/i18n_translate_agy.py translate --locales de fr
    uv run python scripts/i18n_translate_agy.py review    --locales de fr
    uv run python scripts/i18n_translate_agy.py apply     --locales de fr

`agy` runs read-only (`--mode plan`) and never gets permission to use tools; the prompts only
contain UI strings, no user data. List models with `agy models`.
"""
from __future__ import annotations

import argparse
import concurrent.futures as cf
import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
LOCALES = ROOT / "electron" / "src" / "renderer" / "src" / "i18n" / "locales"
DEFAULT_STAGING = ROOT.parent / "i18n_staging"
TRANSLATOR = "gemini-4-argon-medium"
REVIEWER = "claude-opus-5-5-medium"

LANGUAGES = {
    "ar": "Arabic (العربية)", "de": "German (Deutsch)", "es": "Spanish (Español)",
    "fr": "French (Français)", "hi": "Hindi (हिन्दी)", "id": "Indonesian (Bahasa Indonesia)",
    "it": "Italian (Italiano)", "ja": "Japanese (日本語)", "ko": "Korean (한국어)",
    "nl": "Dutch (Nederlands)", "pl": "Polish (Polski)", "pt": "Portuguese (Português)",
    "ru": "Russian (Русский)", "sv": "Swedish (Svenska)", "th": "Thai (ไทย)",
    "tr": "Turkish (Türkçe)", "uk": "Ukrainian (Українська)",
    "zh-CN": "Simplified Chinese (简体中文)", "zh-TW": "Traditional Chinese (繁體中文)",
}
PLACEHOLDER = re.compile(r"\{\{[^}]*\}\}")
NO_TOOLS = "IMPORTANT: Answer directly from your own knowledge. Do NOT use any tool, command, file or web access.\n"
GLOSSARY = (
    "Keep these unchanged: VoiceStudio, ACE-Step, LaMa, STTN, ProPainter, OpenCV, RapidOCR, YouTube, "
    "Twilio, HuggingFace, ffmpeg, file formats (MP4, WAV, SRT...), key combos (Ctrl/Cmd+K), units "
    "(MB, GB, ms, bpm, BPM). 'Dub'/'dubbing' means re-voicing a video in another language. "
    "'Engine' is a software component that runs a model."
)


# ───────────────────────────────────────────────────────────── catalog helpers

def flat(d: dict, prefix: str = "") -> dict[str, str]:
    out: dict[str, str] = {}
    for k, v in d.items():
        key = f"{prefix}.{k}" if prefix else k
        out.update(flat(v, key) if isinstance(v, dict) else {key: v})
    return out


def read_locale(code: str) -> tuple[dict, str]:
    raw = (LOCALES / f"{code}.json").read_text(encoding="utf-8")
    newline = "\r\n" if "\r\n" in raw else "\n"
    return json.loads(raw.replace("\r\n", "\n")), newline


def set_key(tree: dict, dotted: str, value: str) -> None:
    node = tree
    parts = dotted.split(".")
    for part in parts[:-1]:
        node = node[part]
    node[parts[-1]] = value


def todo_for(code: str) -> dict[str, str]:
    en = flat(read_locale("en")[0])
    vi = flat(read_locale("vi")[0])
    loc = flat(read_locale(code)[0])
    return {k: en[k] for k in en
            if isinstance(en[k], str) and vi.get(k) != en[k] and loc.get(k) == en[k]
            and re.search(r"[A-Za-z]{2,}", en[k])}


# ───────────────────────────────────────────────────────────── agy + validation

def run_agy(prompt: str, model: str, timeout: int = 600) -> str:
    proc = subprocess.run(["agy", "--mode", "plan", "--model", model, "-p", NO_TOOLS + prompt],
                          capture_output=True, text=True, encoding="utf-8", timeout=timeout)
    if proc.returncode != 0 or "permission" in proc.stderr.lower() and not proc.stdout.strip():
        raise RuntimeError(f"agy failed ({proc.returncode}): {proc.stderr.strip()[:300]}")
    return proc.stdout


def extract_json(text: str) -> dict:
    match = re.search(r"\{.*\}", text, re.S)
    if not match:
        raise ValueError("no JSON object in the answer")
    return json.loads(match.group(0))


def placeholders(text: str) -> list[str]:
    return sorted(PLACEHOLDER.findall(text))


def validate(src: dict[str, str], out: dict) -> tuple[dict[str, str], dict[str, str]]:
    """Return (accepted, rejected_reason) for one batch."""
    good: dict[str, str] = {}
    bad: dict[str, str] = {}
    for key, source in src.items():
        value = out.get(key)
        if not isinstance(value, str) or not value.strip():
            bad[key] = "missing or empty"
        elif placeholders(value) != placeholders(source):
            bad[key] = "placeholders changed"
        elif re.search(r"```|^\s*\{(?!\{)|</?[a-z]+>", value) and not re.search(r"</?[a-z]+>", source):
            bad[key] = "markup leaked in"
        elif ("\n" in source) != ("\n" in value):
            bad[key] = "line breaks changed"
        else:
            good[key] = value.strip() if "\n" not in source else value
    return good, bad


def batches(items: dict[str, str], size: int):
    keys = list(items)
    for i in range(0, len(keys), size):
        yield {k: items[k] for k in keys[i:i + size]}


# ───────────────────────────────────────────────────────────── steps

def translate_prompt(code: str, batch: dict[str, str]) -> str:
    return (
        f"You are a professional software localizer. Translate these UI strings of a desktop voice-dubbing "
        f"app from English to {LANGUAGES[code]}.\n"
        f"Rules: keep every {{{{placeholder}}}} exactly as written; keep \\n line breaks; be concise (buttons and "
        f"table headers are narrow); use the natural, standard term a native user expects and plain everyday "
        f"wording a non-expert understands; keep established technical terms (model and engine names, seed, "
        f"LoRA, BPM, CFG, ASR, TTS, GPU/CPU, codec and format names) as they are; the key name shows "
        f"the context (keys ending _one/_other/_few/_many are plural forms of the same sentence).\n"
        f"{GLOSSARY}\n"
        f"Return ONLY a JSON object mapping each key to its translation, same keys, no commentary.\n\n"
        + json.dumps(batch, ensure_ascii=False, indent=1))


def review_prompt(code: str, pairs: dict[str, dict[str, str]]) -> str:
    return (
        f"You are a native {LANGUAGES[code]} localization reviewer for a desktop voice-dubbing app. Below, each key "
        f"has the English source and a machine translation. Check meaning, natural phrasing, consistency, brevity "
        f"for a narrow UI, and that every {{{{placeholder}}}} is intact. {GLOSSARY}\n"
        f"Return ONLY a JSON object: for every key either {{\"ok\": true}} or {{\"fix\": \"<corrected translation>\"}}. "
        f"Fix only real errors (wrong meaning, unnatural, wrong register); do not rewrite acceptable text.\n\n"
        + json.dumps(pairs, ensure_ascii=False, indent=1))


def load(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}


def save(path: Path, data: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")


def do_translate(code: str, staging: Path, size: int, model: str) -> str:
    path = staging / f"{code}.translated.json"
    done = load(path)
    todo = {k: v for k, v in todo_for(code).items() if k not in done}
    rejected: dict[str, str] = {}
    for batch in batches(todo, size):
        for attempt in (1, 2):
            try:
                good, bad = validate(batch, extract_json(run_agy(translate_prompt(code, batch), model)))
            except Exception as exc:  # network, parse, agy error
                good, bad = {}, {k: f"error: {exc}"[:120] for k in batch}
            done.update(good)
            save(path, done)
            batch = {k: v for k, v in batch.items() if k in bad}
            rejected = {**{k: r for k, r in rejected.items() if k in batch}, **bad} if batch else {}
            if not batch:
                break
    return f"{code}: translated {len(done)} (skipped {len(rejected)}: {sorted(rejected)[:3]})"


def do_review(code: str, staging: Path, size: int, model: str) -> str:
    translated = load(staging / f"{code}.translated.json")
    path = staging / f"{code}.reviewed.json"
    reviewed = load(path)
    en = flat(read_locale("en")[0])
    todo = {k: v for k, v in translated.items() if k not in reviewed}
    for batch in batches(todo, size):
        pairs = {k: {"en": en[k], "tr": v} for k, v in batch.items()}
        try:
            verdicts = extract_json(run_agy(review_prompt(code, pairs), model))
        except Exception as exc:
            print(f"{code}: review batch failed: {exc}", file=sys.stderr)
            continue
        for key, verdict in verdicts.items():
            if key not in batch or not isinstance(verdict, dict):
                continue
            if verdict.get("ok") is True:
                reviewed[key] = batch[key]
            elif isinstance(verdict.get("fix"), str):
                good, _ = validate({key: en[key]}, {key: verdict["fix"]})
                if good:  # a fix that breaks placeholders is dropped, the original stays unreviewed
                    reviewed[key] = good[key]
        save(path, reviewed)
    fixed = sum(1 for k, v in reviewed.items() if translated.get(k) != v)
    return f"{code}: reviewed {len(reviewed)}/{len(translated)} (reviewer changed {fixed})"


def do_export(code: str, staging: Path) -> str:
    """Write the not-yet-reviewed pairs for a reviewer that is not `agy` (e.g. a subagent)."""
    translated = load(staging / f"{code}.translated.json")
    reviewed = load(staging / f"{code}.reviewed.json")
    en = flat(read_locale("en")[0])
    pairs = {k: {"en": en[k], "tr": v} for k, v in translated.items() if k not in reviewed}
    save(staging / f"{code}.to_review.json", pairs)
    return f"{code}: {len(pairs)} strings exported to {code}.to_review.json"


def do_merge(code: str, staging: Path) -> str:
    """Merge verdicts written to <code>.external_review.json ({key: {ok|fix}}) into reviewed.json."""
    translated = load(staging / f"{code}.translated.json")
    verdicts = load(staging / f"{code}.external_review.json")
    path = staging / f"{code}.reviewed.json"
    reviewed = load(path)
    en = flat(read_locale("en")[0])
    for key, verdict in verdicts.items():
        if key not in translated or not isinstance(verdict, dict):
            continue
        if verdict.get("ok") is True:
            reviewed[key] = translated[key]
        elif isinstance(verdict.get("fix"), str):
            good, _ = validate({key: en[key]}, {key: verdict["fix"]})
            if good:
                reviewed[key] = good[key]
    save(path, reviewed)
    return f"{code}: reviewed {len(reviewed)}/{len(translated)} after merge"


def do_apply(code: str, staging: Path) -> str:
    reviewed = load(staging / f"{code}.reviewed.json")
    en = flat(read_locale("en")[0])
    good, bad = validate({k: en[k] for k in reviewed}, reviewed)
    tree, newline = read_locale(code)
    for key, value in good.items():
        set_key(tree, key, value)
    text = json.dumps(tree, ensure_ascii=False, indent=2) + "\n"
    (LOCALES / f"{code}.json").write_text(text.replace("\n", newline), encoding="utf-8", newline="")
    return f"{code}: applied {len(good)} strings (rejected {len(bad)})"


# ───────────────────────────────────────────────────────────── vi rewrite (polish an existing locale)
#
#   rewrite  current vi + en -> <staging>/vi.rewrite.json  {key: {en, old, new, reason}}  (changed keys only)
#   sheet    vi.rewrite.json -> vi.review.csv + vi.review.html for the native-speaker review
#
# Backends: `agy` (default, no key) or `api` (Gemini API, GEMINI_API_KEY from the environment, never
# written anywhere). Run the API backend without touching pyproject.toml:
#   uv run --with google-genai python scripts/i18n_translate_agy.py rewrite --backend api ...

TAG = re.compile(r"</?\d+>")
REASONS = ("case", "term", "mistranslation", "unit", "wordy", "tone")
VI_GLOSSARY = """Vietnamese glossary (use exactly these):
- voice cloning / clone a voice -> nhân bản giọng; dub / dubbing -> lồng tiếng; subtitle(s) / caption(s) -> phụ đề;
  hardsub / burn in subtitles -> phụ đề cứng / in phụ đề vào video
- engine -> keep the English word "engine" (never "công cụ", which means "tool"); model -> mô hình
- render / export a video -> xuất video; "rendered in {{gen}}s" (generation time) -> "tạo trong {{gen}} giây"
- voice design -> thiết kế giọng; dictation -> đọc chính tả; transcribe / transcript -> chép lời / bản chép lời
- segment -> đoạn; timeline -> dòng thời gian; track, clip -> track, clip; preview -> xem trước; cache -> bộ nhớ đệm
- Settings -> Cài đặt; toggle X -> "Bật/tắt X" or a concrete verb (e.g. "Ẩn/hiện thanh bên"), never "Chuyển đổi"
- "{{x}}s" (seconds): "{{x}} giây" in sentences; keep "{{x}}s" only in very short labels/badges
- Keep unchanged: VoiceStudio, eVoice Studio, engine/model names (IndexTTS, CosyVoice, OmniVoice, VoxCPM, Supertonic...),
  Hugging Face, FFmpeg, yt-dlp, Twilio, YouTube, file formats (MP4, WAV, SRT), key combos, units (MB, GB, ms, BPM),
  environment variable names (e.g. OMNIVOICE_API_KEY), every {{placeholder}} and every <1>...</1> tag."""
VI_STYLE = """Style: natural, short, everyday Vietnamese a non-technical user understands at a glance.
Sentence case: capitalise only the first letter of labels, buttons, headings (and proper nouns).
Buttons are short verbs ("Lưu", "Xuất video", "Thử lại"). Avoid starting every sentence with "Hãy".
Do not address the user with a pronoun (no "bạn"); phrase around it. Keep labels/buttons within ~1.4x the English length.
Errors say what happened and what to do."""


def run_api(prompt: str, model: str) -> str:
    import os
    try:
        from google import genai  # dev-only; see `uv run --with google-genai` above
    except ImportError as exc:
        raise SystemExit("google-genai missing: run via `uv run --with google-genai python ...`") from exc
    if not os.environ.get("GEMINI_API_KEY"):
        raise SystemExit("GEMINI_API_KEY is not set (the key is read from the environment only)")
    client = genai.Client()
    interaction = client.interactions.create(
        model=model, input=prompt, store=False,
        generation_config={"thinking_level": "low"},
        response_format={"type": "text", "mime_type": "application/json", "schema": {
            "type": "object", "additionalProperties": {"type": "object", "properties": {
                "vi": {"type": "string"}, "reason": {"type": "string", "enum": list(REASONS)}},
                "required": ["vi", "reason"]}}},
    )
    return interaction.output_text or ""


def rewrite_prompt(pairs: dict[str, dict[str, str]]) -> str:
    return (
        "You are a native Vietnamese UI writer polishing the Vietnamese interface of a desktop app for voice cloning, "
        "voice design, video dubbing, subtitles and promo/video editing. Each key has the English source (en) and the "
        "current Vietnamese (vi). The key name shows where the text appears.\n"
        f"{VI_GLOSSARY}\n{VI_STYLE}\n"
        "Return ONLY a JSON object containing just the keys whose Vietnamese should change, each as "
        "{\"vi\": \"<new text>\", \"reason\": one of " + ", ".join(REASONS) + "}. "
        "Leave out keys that are already correct and natural. Keep \\n line breaks. "
        "Keys ending _one/_other are plural forms of one sentence: keep them consistent.\n\n"
        + json.dumps(pairs, ensure_ascii=False, indent=1))


def validate_rewrite(en: dict[str, str], vi: dict[str, str], out: dict) -> tuple[dict, dict]:
    good: dict[str, dict] = {}
    bad: dict[str, str] = {}
    for key, item in out.items():
        if key not in en or not isinstance(item, dict):
            bad[key] = "unknown key or bad shape"
            continue
        new, reason = item.get("vi"), item.get("reason")
        if reason not in REASONS:
            bad[key] = f"bad reason {reason!r}"
        elif not isinstance(new, str) or not new.strip():
            bad[key] = "missing or empty"
        elif placeholders(new) != placeholders(en[key]):
            bad[key] = "placeholders changed"
        elif re.search(r"\w", PLACEHOLDER.sub("", en[key])) and not re.search(r"\w", PLACEHOLDER.sub("", new)):
            bad[key] = "placeholder-only value"  # same rule as tests/test_locale_parity.py
        elif sorted(TAG.findall(new)) != sorted(TAG.findall(en[key])):
            bad[key] = "tags changed"
        elif re.search(r"```|</?[a-z]+>", new) or "_V_" in new:
            bad[key] = "markup leaked in"
        elif ("\n" in en[key]) != ("\n" in new):
            bad[key] = "line breaks changed"
        elif new.strip() != vi[key]:
            good[key] = {"en": en[key], "old": vi[key], "new": new.strip(), "reason": reason}
    return good, bad


def rewrite_todo(locales_dir: Path, prefixes: list[str], keys: list[str], limit: int) -> tuple[dict, dict, dict]:
    load_flat = lambda c: flat(json.loads((locales_dir / f"{c}.json").read_text(encoding="utf-8")))
    en, vi = load_flat("en"), load_flat("vi")
    # Strings vi deliberately keeps in English (brands, units, key combos) stay out: todo_for() uses them.
    pool = [k for k in en if isinstance(en[k], str) and k in vi and vi[k] != en[k]]
    picked = [k for k in keys if k in pool]
    if prefixes:
        per = max(1, (limit - len(picked)) // len(prefixes)) if limit else None
        for p in prefixes:
            picked += [k for k in pool if k.startswith(p) and k not in picked][:per]
    elif not keys:
        picked = pool
    picked = picked[:limit] if limit else picked
    return en, vi, {k: {"en": en[k], "vi": vi[k]} for k in picked}


def do_rewrite(args) -> str:
    en, vi, todo = rewrite_todo(args.locales_dir, args.prefix, args.key, args.limit)
    path = args.staging / "vi.rewrite.json"
    done = load(path)
    seen = set(load(args.staging / "vi.rewrite.seen.json"))
    todo = {k: v for k, v in todo.items() if k not in seen}
    call = (lambda p: run_api(p, args.api_model)) if args.backend == "api" else (lambda p: run_agy(p, args.translator))
    rejected: dict[str, str] = {}
    for batch in batches(todo, args.batch):
        try:
            good, bad = validate_rewrite(en, vi, extract_json(call(rewrite_prompt(batch))))
        # Network, parse or agy error: leave the batch unseen so a rerun retries it.
        except Exception as exc:  # noqa: BLE001
            print(f"vi: rewrite batch failed: {exc}", file=sys.stderr)
            continue
        done.update(good)
        rejected.update(bad)
        seen.update(batch)
        save(path, done)
        save(args.staging / "vi.rewrite.seen.json", sorted(seen))
    return f"vi: looked at {len(seen)} keys, {len(done)} changes proposed, {len(rejected)} rejected {sorted(rejected.items())[:3]}"


def do_sheet(args) -> str:
    import csv
    import html
    rows = load(args.staging / "vi.rewrite.json")
    auto = set(args.auto_accept)
    # Rows that still need a human first, then the pre-accepted ones; each group by namespace.
    order = sorted(rows, key=lambda k: (rows[k]["reason"] in auto, k.split(".")[0], k))
    with (args.staging / "vi.review.csv").open("w", encoding="utf-8-sig", newline="") as fh:
        w = csv.writer(fh)
        w.writerow(["key", "en", "vi_old", "vi_new", "reason", "accept (Y/N)", "manual_fix"])
        for k in order:
            r = rows[k]
            w.writerow([k, r["en"], r["old"], r["new"], r["reason"], "Y" if r["reason"] in auto else "", ""])
    e = html.escape
    todo = [k for k in order if rows[k]["reason"] not in auto]
    body = "".join(
        f"<tr><td><code>{e(k)}</code></td><td>{e(rows[k]['en'])}</td><td class=old>{e(rows[k]['old'])}</td>"
        f"<td class=new>{e(rows[k]['new'])}</td><td>{e(rows[k]['reason'])}</td></tr>" for k in todo)
    note = f" ({len(rows) - len(todo)} rows auto-accepted: {', '.join(sorted(auto))})" if auto else ""
    (args.staging / "vi.review.html").write_text(
        "<!doctype html><meta charset=utf-8><title>vi review</title><style>body{font:14px system-ui;margin:16px}"
        "table{border-collapse:collapse;width:100%}td,th{border:1px solid #ccc;padding:6px;vertical-align:top}"
        ".old{color:#a33}.new{color:#063;font-weight:600}code{font-size:12px}</style>"
        f"<h1>vi rewrite: {len(todo)} to review{e(note)}</h1>"
        "<table><tr><th>key<th>English<th>vi cũ<th>vi mới<th>lý do</tr>"
        f"{body}</table>", encoding="utf-8")
    return f"vi: wrote vi.review.csv ({len(rows)} rows) and vi.review.html ({len(todo)} to review) in {args.staging}"


def do_apply_vi(args) -> str:
    """Apply the reviewed CSV to <locales-dir>/vi.json: manual_fix wins, else vi_new on Y; keys absent
    from that folder's en.json (another branch) are skipped, and everything is re-validated."""
    import csv
    en_tree = json.loads((args.locales_dir / "en.json").read_text(encoding="utf-8"))
    en = flat(en_tree)
    vi_path = args.locales_dir / "vi.json"
    raw = vi_path.read_text(encoding="utf-8")
    newline = "\r\n" if "\r\n" in raw else "\n"
    tree = json.loads(raw)
    vi = flat(tree)
    picked: dict[str, dict] = {}
    with (args.staging / "vi.review.csv").open(encoding="utf-8-sig", newline="") as fh:
        for row in csv.DictReader(fh):
            fix, ok = row["manual_fix"].strip(), row["accept (Y/N)"].strip().upper() == "Y"
            if row["key"] in en and row["key"] in vi and (fix or ok):
                picked[row["key"]] = {"vi": fix or row["vi_new"], "reason": row["reason"]}
    good, bad = validate_rewrite(en, vi, picked)
    for key, item in good.items():
        set_key(tree, key, item["new"])
    text = json.dumps(tree, ensure_ascii=False, indent=2) + "\n"
    vi_path.write_text(text.replace("\n", newline), encoding="utf-8", newline="")
    return f"vi: applied {len(good)} to {vi_path} (rejected {len(bad)}: {sorted(bad.items())[:3]})"


def main() -> int:
    if len(sys.argv) > 1 and sys.argv[1] in ("rewrite", "sheet", "apply-vi"):
        ap = argparse.ArgumentParser(description="Polish the existing vi catalog (changed keys only).")
        ap.add_argument("step", choices=["rewrite", "sheet", "apply-vi"])
        ap.add_argument("--auto-accept", nargs="*", default=[], choices=REASONS,
                        help="sheet: pre-fill Y for these reasons so the review covers only the rest")
        ap.add_argument("--staging", type=Path, default=DEFAULT_STAGING)
        ap.add_argument("--locales-dir", type=Path, default=LOCALES,
                        help="folder holding en.json + vi.json (e.g. extracted from another branch)")
        ap.add_argument("--backend", choices=["agy", "api"], default="agy")
        ap.add_argument("--translator", default="gemini-4-argon-low", help="agy model")
        ap.add_argument("--api-model", default="gemini-4-argon")
        ap.add_argument("--batch", type=int, default=50)
        ap.add_argument("--prefix", nargs="*", default=[], help="only keys under these namespaces")
        ap.add_argument("--key", nargs="*", default=[], help="always include these keys")
        ap.add_argument("--limit", type=int, default=0, help="cap on keys looked at (trial runs)")
        args = ap.parse_args()
        print({"rewrite": do_rewrite, "sheet": do_sheet, "apply-vi": do_apply_vi}[args.step](args))
        return 0
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("step", choices=["plan", "translate", "review", "export", "merge", "apply"])
    ap.add_argument("--locales", nargs="*", default=sorted(LANGUAGES))
    ap.add_argument("--staging", type=Path, default=DEFAULT_STAGING)
    ap.add_argument("--batch", type=int, default=50)
    ap.add_argument("--workers", type=int, default=3)
    ap.add_argument("--translator", default=TRANSLATOR)
    ap.add_argument("--reviewer", default=REVIEWER)
    args = ap.parse_args()
    unknown = [c for c in args.locales if c not in LANGUAGES]
    if unknown:
        ap.error(f"unknown locales: {unknown}")

    if args.step == "plan":
        total = 0
        for code in args.locales:
            n = len(todo_for(code))
            total += n
            print(f"{code}: {n} strings to translate")
        print(f"total {total} -> about {-(-total // args.batch)} translate + as many review calls")
        return 0
    if args.step in ("apply", "export", "merge"):
        action = {"apply": do_apply, "export": do_export, "merge": do_merge}[args.step]
        for code in args.locales:
            print(action(code, args.staging))
        return 0
    job = (lambda c: do_translate(c, args.staging, args.batch, args.translator)) if args.step == "translate" \
        else (lambda c: do_review(c, args.staging, args.batch, args.reviewer))
    with cf.ThreadPoolExecutor(max_workers=args.workers) as pool:
        for line in pool.map(job, args.locales):
            print(line, flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
