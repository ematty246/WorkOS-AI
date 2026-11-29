#!/usr/bin/env python3
"""
WorkOS Voice Guide — narration generator.

Reads the tour narration from  frontend/src/tour/languages/<lang>.json  and writes
pre-generated MP3 files plus a manifest to  frontend/public/narration/ :

    public/narration/manifest.json
    public/narration/en/<key>.mp3
    public/narration/ta/<key>.mp3
    ...

The web app only ever plays these files. It never calls a TTS service at runtime,
and it keeps working (with on-screen subtitles) before any audio exists.

Uses the `edge-tts` package. Edge TTS is an unofficial client for Microsoft Edge's
online "Read aloud" service: it needs internet access, it is not a supported
Microsoft API and it may change or stop working without notice. Check Microsoft's
terms and verify that you are permitted to generate and redistribute the audio
before shipping these files.

Usage (run from the frontend folder, or anywhere: paths are resolved from this file):

    python scripts/generate_narration.py --validate-only
    python scripts/generate_narration.py --language all
    python scripts/generate_narration.py --language ta
    python scripts/generate_narration.py --language all --force
    python scripts/generate_narration.py --retry-failed

Requires Python 3.9+ and:  pip install edge-tts
"""

from __future__ import annotations

import argparse
import asyncio
import hashlib
import json
import os
import re
import sys
import time
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Dict, List, Optional, Tuple

# --------------------------------------------------------------------------- settings

VOICES: Dict[str, str] = {
    "en": "en-IN-NeerjaNeural",
    "ta": "ta-IN-PallaviNeural",
    "hi": "hi-IN-SwaraNeural",
    "te": "te-IN-ShrutiNeural",
    "ml": "ml-IN-SobhanaNeural",
    "kn": "kn-IN-SapnaNeural",
}
LANG_ORDER = ["en", "ta", "hi", "te", "ml", "kn"]
RATE = "-20%"
VOLUME = "+0%"
PITCH = "+0Hz"

# Bump when the way audio is produced changes, so every file is regenerated once.
FORMAT_VERSION = 1
MANIFEST_VERSION = 1
SOURCE_LANG = "en"
# Keys spoken outside the step list (welcome modal, completion screen, voice preview).
EXTRA_KEYS = ["tour.welcome", "tour.complete", "tour.preview"]
SAFE_KEY = re.compile(r"^[A-Za-z0-9_.\-]+$")

# --------------------------------------------------------------------------- console


def setup_console() -> None:
    """UTF-8 output on Windows consoles (Tamil, Hindi, Telugu, Malayalam, Kannada text)."""
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8", errors="replace")  # type: ignore[attr-defined]
        except Exception:
            pass


def say(msg: str = "") -> None:
    print(msg, flush=True)


def human_size(n: int) -> str:
    size = float(n)
    for unit in ("B", "KB", "MB", "GB"):
        if size < 1024 or unit == "GB":
            return f"{size:.0f} {unit}" if unit == "B" else f"{size:.1f} {unit}"
        size /= 1024
    return f"{n} B"


# --------------------------------------------------------------------------- paths


def resolve_frontend(arg: Optional[str]) -> Path:
    if arg:
        return Path(arg).expanduser().resolve()
    # scripts/generate_narration.py -> frontend/
    return Path(__file__).resolve().parent.parent


# --------------------------------------------------------------------------- loading & validation


@dataclass
class Validation:
    errors: List[str] = field(default_factory=list)
    warnings: List[str] = field(default_factory=list)


def load_pack(path: Path) -> dict:
    with path.open("r", encoding="utf-8-sig") as f:
        return json.load(f)


def narration_texts(pack: dict) -> Dict[str, str]:
    steps = pack.get("steps") or {}
    out: Dict[str, str] = {}
    for key, entry in steps.items():
        text = entry.get("narration") if isinstance(entry, dict) else None
        out[key] = text.strip() if isinstance(text, str) else ""
    return out


def validate(lang_dir: Path, langs: List[str]) -> Tuple[Validation, Dict[str, Dict[str, str]]]:
    v = Validation()
    texts: Dict[str, Dict[str, str]] = {}
    packs: Dict[str, dict] = {}

    for lang in sorted(set(langs) | {SOURCE_LANG}, key=LANG_ORDER.index):
        path = lang_dir / f"{lang}.json"
        if not path.is_file():
            v.errors.append(f"{lang}: missing file {path}")
            continue
        try:
            packs[lang] = load_pack(path)
        except (json.JSONDecodeError, UnicodeDecodeError) as e:
            v.errors.append(f"{lang}: cannot parse {path.name}: {e}")
            continue
        if not isinstance(packs[lang].get("steps"), dict) or not isinstance(packs[lang].get("ui"), dict):
            v.errors.append(f"{lang}: {path.name} must contain 'ui' and 'steps' objects")
            packs.pop(lang)
            continue
        texts[lang] = narration_texts(packs[lang])

    if SOURCE_LANG not in packs:
        v.errors.append("English (en.json) is the reference for the key list and must load.")
        return v, texts

    ref_steps = set(packs[SOURCE_LANG]["steps"])
    ref_ui = set(packs[SOURCE_LANG]["ui"])
    for k in EXTRA_KEYS:
        if k not in ref_steps:
            v.errors.append(f"en: required key '{k}' is missing")

    for lang, pack in packs.items():
        steps = set(pack["steps"])
        ui = set(pack["ui"])
        missing = sorted(ref_steps - steps)
        extra = sorted(steps - ref_steps)
        if missing:
            v.errors.append(f"{lang}: {len(missing)} narration key(s) missing: {', '.join(missing[:12])}{' …' if len(missing) > 12 else ''}")
        if extra:
            v.warnings.append(f"{lang}: {len(extra)} key(s) not in en.json (ignored): {', '.join(extra[:12])}")
        if ref_ui - ui:
            v.errors.append(f"{lang}: {len(ref_ui - ui)} interface label(s) missing: {', '.join(sorted(ref_ui - ui)[:12])}")
        for key, entry in pack["steps"].items():
            if not SAFE_KEY.match(key):
                v.errors.append(f"{lang}: key '{key}' contains characters that are unsafe in file names")
            if not isinstance(entry, dict):
                v.errors.append(f"{lang}: '{key}' must be an object with title and narration")
                continue
            if not str(entry.get("title") or "").strip():
                v.errors.append(f"{lang}: '{key}' has an empty title")
            text = str(entry.get("narration") or "").strip()
            if not text:
                v.errors.append(f"{lang}: '{key}' has empty narration")
            elif re.search(r"\{\w+\}", text):
                v.errors.append(f"{lang}: '{key}' narration contains a placeholder, which would be read aloud")
            elif len(text) > 600:
                v.warnings.append(f"{lang}: '{key}' narration is long ({len(text)} characters)")
        # Placeholders in UI labels must match English.
        for key in ref_ui & ui:
            a = set(re.findall(r"\{\w+\}", str(packs[SOURCE_LANG]["ui"][key])))
            b = set(re.findall(r"\{\w+\}", str(pack["ui"][key])))
            if a != b:
                v.errors.append(f"{lang}: ui '{key}' placeholders {sorted(b)} do not match English {sorted(a)}")
    return v, texts


async def check_voices(langs: List[str]) -> Tuple[List[str], Optional[str]]:
    """Returns (problems, network_error). Needs internet access."""
    import edge_tts  # noqa: WPS433

    try:
        voices = await edge_tts.list_voices()
    except Exception as e:  # network or service problem
        return [], f"{type(e).__name__}: {e}"
    names = {v.get("ShortName") for v in voices}
    return [f"{lang}: voice {VOICES[lang]} is not offered by the service" for lang in langs if VOICES[lang] not in names], None


# --------------------------------------------------------------------------- manifest


def text_hash(lang: str, text: str) -> str:
    h = hashlib.sha256()
    for part in (str(FORMAT_VERSION), VOICES[lang], RATE, VOLUME, PITCH, text):
        h.update(part.encode("utf-8"))
        h.update(b"\x00")
    return h.hexdigest()


def read_manifest(path: Path) -> dict:
    try:
        with path.open("r", encoding="utf-8") as f:
            data = json.load(f)
        if isinstance(data, dict) and isinstance(data.get("languages"), dict):
            return data
    except (OSError, json.JSONDecodeError):
        pass
    return {"languages": {}}


def write_json_atomic(path: Path, data: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    with tmp.open("w", encoding="utf-8", newline="\n") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
        f.write("\n")
    os.replace(tmp, path)


# --------------------------------------------------------------------------- generation


@dataclass
class Job:
    lang: str
    key: str
    text: str
    digest: str
    target: Path
    rel: str


@dataclass
class Totals:
    generated: int = 0
    skipped: int = 0
    failed: int = 0
    bytes: int = 0
    failures: List[str] = field(default_factory=list)


async def synthesize(job: Job, retries: int, timeout: float) -> int:
    import edge_tts  # noqa: WPS433

    job.target.parent.mkdir(parents=True, exist_ok=True)
    tmp = job.target.with_name(job.target.name + ".part")
    last: Optional[BaseException] = None
    for attempt in range(1, retries + 1):
        try:
            if tmp.exists():
                tmp.unlink()
            communicate = edge_tts.Communicate(job.text, VOICES[job.lang], rate=RATE, volume=VOLUME, pitch=PITCH)
            await asyncio.wait_for(communicate.save(str(tmp)), timeout=timeout)
            size = tmp.stat().st_size if tmp.exists() else 0
            if size <= 0:
                raise RuntimeError("the service returned no audio")
            os.replace(tmp, job.target)
            return size
        except Exception as e:  # retry network / service errors with backoff
            last = e
            if attempt < retries:
                await asyncio.sleep(min(2 ** attempt, 20))
    try:
        if tmp.exists():
            tmp.unlink()
    except OSError:
        pass
    raise RuntimeError(f"{type(last).__name__}: {last}" if last else "unknown error")


async def run_generation(args: argparse.Namespace, frontend: Path, langs: List[str], texts: Dict[str, Dict[str, str]]) -> int:
    out_dir = frontend / "public" / "narration"
    manifest_path = out_dir / "manifest.json"
    manifest = read_manifest(manifest_path)
    order = list(texts[SOURCE_LANG].keys())

    jobs: List[Job] = []
    totals = Totals()
    for lang in langs:
        section = manifest["languages"].setdefault(lang, {})
        section["voice"] = VOICES[lang]
        entries: dict = section.setdefault("entries", {})
        for key in order:
            text = texts[lang].get(key, "")
            digest = text_hash(lang, text)
            rel = f"{lang}/{key}.mp3"
            target = out_dir / lang / f"{key}.mp3"
            prev = entries.get(key) or {}
            exists = target.is_file() and target.stat().st_size > 0
            up_to_date = exists and prev.get("status") == "ok" and prev.get("hash") == digest
            if args.retry_failed:
                needs = prev.get("status") == "failed" or (prev.get("status") == "ok" and not exists)
            else:
                needs = args.force or not up_to_date
            if not needs:
                if up_to_date:
                    totals.skipped += 1
                    totals.bytes += target.stat().st_size
                continue
            jobs.append(Job(lang, key, text, digest, target, rel))
        # Drop entries for keys that no longer exist (files are reported, not deleted, unless --prune).
        for stale in sorted(set(entries) - set(order)):
            entries.pop(stale, None)

    if not jobs:
        say("Nothing to generate: every narration file is up to date." if not args.retry_failed else "No failed entries to retry.")
    else:
        say(f"Generating {len(jobs)} file(s) with {args.concurrency} parallel request(s)…")

    sem = asyncio.Semaphore(max(1, args.concurrency))
    done = 0
    lock = asyncio.Lock()
    started = time.monotonic()
    last_save = started

    async def worker(job: Job) -> None:
        nonlocal done, last_save
        async with sem:
            entry = {"path": job.rel, "hash": job.digest, "voice": VOICES[job.lang]}
            try:
                size = await synthesize(job, args.retries, args.timeout)
                entry.update(status="ok", size=size)
                ok, info = True, human_size(size)
            except Exception as e:
                entry.update(status="failed", error=str(e)[:300])
                ok, info = False, str(e)[:160]
        async with lock:
            manifest["languages"][job.lang]["entries"][job.key] = entry
            done += 1
            if ok:
                totals.generated += 1
                totals.bytes += entry["size"]
            else:
                totals.failed += 1
                totals.failures.append(f"{job.lang}/{job.key}: {info}")
            say(f"[{done:>4}/{len(jobs)}] {job.lang} {'ok    ' if ok else 'FAILED'} {job.key}  {info}")
            # Save progress regularly so an interrupted run resumes where it stopped.
            if time.monotonic() - last_save > 5:
                finalize_manifest(manifest, langs)
                write_json_atomic(manifest_path, manifest)
                last_save = time.monotonic()

    try:
        await asyncio.gather(*(worker(j) for j in jobs))
    finally:
        finalize_manifest(manifest, langs)
        write_json_atomic(manifest_path, manifest)

    # Report
    say()
    say("Summary")
    say(f"  generated : {totals.generated}")
    say(f"  up to date: {totals.skipped}")
    say(f"  failed    : {totals.failed}")
    missing = []
    for lang in langs:
        entries = manifest["languages"][lang]["entries"]
        for key in order:
            e = entries.get(key)
            if not e or e.get("status") != "ok" or not (out_dir / lang / f"{key}.mp3").is_file():
                missing.append(f"{lang}/{key}")
    say(f"  missing   : {len(missing)}")
    say(f"  audio size: {human_size(totals.bytes)} for {len(langs)} language(s)")
    say(f"  manifest  : {manifest_path}")
    say(f"  time      : {time.monotonic() - started:.0f} s")
    if totals.failures:
        say()
        say("Failures (run again with --retry-failed):")
        for f in totals.failures[:50]:
            say("  " + f)
    if missing and not totals.failures:
        say("  missing (first 20): " + ", ".join(missing[:20]))

    orphans = []
    for lang in langs:
        folder = out_dir / lang
        if folder.is_dir():
            known = {f"{k}.mp3" for k in order}
            orphans += [p for p in folder.glob("*.mp3") if p.name not in known]
    if orphans:
        if args.prune:
            for p in orphans:
                p.unlink()
            say(f"Removed {len(orphans)} file(s) for narration keys that no longer exist.")
        else:
            say(f"Note: {len(orphans)} file(s) belong to keys that no longer exist. Run with --prune to delete them.")
    return 1 if totals.failed or missing else 0


def finalize_manifest(manifest: dict, langs: List[str]) -> None:
    manifest["version"] = MANIFEST_VERSION
    manifest["format_version"] = FORMAT_VERSION
    manifest["generator"] = "scripts/generate_narration.py (edge-tts)"
    manifest["settings"] = {"rate": RATE, "volume": VOLUME, "pitch": PITCH}
    manifest["updated_at"] = datetime.now(timezone.utc).replace(microsecond=0).isoformat()
    for lang, section in manifest["languages"].items():
        entries = section.get("entries", {})
        ok = [e for e in entries.values() if e.get("status") == "ok"]
        section["voice"] = VOICES.get(lang, section.get("voice"))
        section["count"] = len(ok)
        section["failed"] = sum(1 for e in entries.values() if e.get("status") == "failed")
        section["bytes"] = sum(int(e.get("size") or 0) for e in ok)
    manifest["languages"] = {k: manifest["languages"][k] for k in LANG_ORDER if k in manifest["languages"]}


# --------------------------------------------------------------------------- main


def parse_args(argv: List[str]) -> argparse.Namespace:
    p = argparse.ArgumentParser(description="Generate WorkOS Voice Guide narration MP3 files with Edge TTS.")
    p.add_argument("--language", default="all", help="all, or one of: " + ", ".join(LANG_ORDER))
    p.add_argument("--force", action="store_true", help="regenerate every file, even if unchanged")
    p.add_argument("--retry-failed", action="store_true", help="only regenerate files that failed last time")
    p.add_argument("--validate-only", action="store_true", help="check the JSON files and voices, generate nothing")
    p.add_argument("--skip-voice-check", action="store_true", help="do not contact the service to confirm the voices")
    p.add_argument("--concurrency", type=int, default=4, help="parallel requests (default 4, keep it small)")
    p.add_argument("--retries", type=int, default=3, help="attempts per file (default 3)")
    p.add_argument("--timeout", type=float, default=60.0, help="seconds per attempt (default 60)")
    p.add_argument("--prune", action="store_true", help="delete MP3 files whose narration key no longer exists")
    p.add_argument("--frontend", help="path to the frontend folder (default: the folder above this script)")
    a = p.parse_args(argv)
    if a.language != "all" and a.language not in VOICES:
        p.error(f"--language must be 'all' or one of {', '.join(LANG_ORDER)}")
    if a.force and a.retry_failed:
        p.error("use either --force or --retry-failed, not both")
    return a


def main(argv: Optional[List[str]] = None) -> int:
    setup_console()
    args = parse_args(sys.argv[1:] if argv is None else argv)
    frontend = resolve_frontend(args.frontend)
    lang_dir = frontend / "src" / "tour" / "languages"
    langs = LANG_ORDER if args.language == "all" else [args.language]

    say("WorkOS Voice Guide narration generator")
    say(f"  frontend : {frontend}")
    say(f"  languages: {', '.join(f'{l} ({VOICES[l]})' for l in langs)}")
    say(f"  settings : rate {RATE}, volume {VOLUME}, pitch {PITCH}")
    say()

    if not lang_dir.is_dir():
        say(f"ERROR: {lang_dir} does not exist. Use --frontend to point at the frontend folder.")
        return 2

    result, texts = validate(lang_dir, langs)
    keys = len(texts.get(SOURCE_LANG, {}))
    say(f"Validation: {keys} narration key(s) per language, {len(langs)} language(s) selected")
    for w in result.warnings:
        say("  warning: " + w)
    for e in result.errors:
        say("  ERROR: " + e)
    if result.errors:
        say("Fix the errors above first. No audio was generated.")
        return 2
    say("  all selected language files are complete")

    try:
        import edge_tts  # noqa: F401
    except ImportError:
        if args.validate_only:
            say("Note: edge-tts is not installed, so the voices were not checked (pip install edge-tts).")
            return 0
        say("ERROR: the edge-tts package is not installed. Run:  pip install edge-tts")
        return 2

    if not args.skip_voice_check:
        problems, network = asyncio.run(check_voices(langs))
        if network:
            say(f"  voice check skipped: could not reach the service ({network})")
            if not args.validate_only:
                say("ERROR: the TTS service is not reachable. Check the internet connection and try again.")
                return 3
        elif problems:
            for pr in problems:
                say("  ERROR: " + pr)
            return 2
        else:
            say("  all voices are available")

    if args.validate_only:
        say("Validation finished. No audio was generated (--validate-only).")
        return 0

    say()
    return asyncio.run(run_generation(args, frontend, langs, texts))


if __name__ == "__main__":
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        print("\nInterrupted. Progress is saved; run the same command again to continue.", flush=True)
        sys.exit(130)
