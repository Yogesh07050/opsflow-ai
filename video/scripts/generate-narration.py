#!/usr/bin/env python3
"""Generate the voice-over clips and the scene timeline the composition is built from.

    uv run --with edge-tts python scripts/generate-narration.py

Writes public/audio/narration/<scene>.mp3 and src/timeline.json. Scene lengths are derived
from the measured narration length plus per-scene lead-in/tail padding, so the picture
always fits the words. Re-run after editing scripts/narration.json.
"""

from __future__ import annotations

import asyncio
import hashlib
import json
import subprocess
from pathlib import Path

import edge_tts

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = json.loads((ROOT / "scripts" / "narration.json").read_text())
OUT_DIR = ROOT / "public" / "audio" / "narration"
TIMELINE = ROOT / "src" / "timeline.json"

FPS = 30
DEFAULT_LEAD_IN = 0.6
DEFAULT_TAIL = 1.0
MIN_SCENE_SECONDS = 4.0


def probe_seconds(path: Path) -> float:
    result = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", str(path)],
        check=True,
        capture_output=True,
        text=True,
    )
    return float(result.stdout.strip())


CACHE = OUT_DIR / "cache.json"  # text hash per clip, so unchanged scenes are not re-synthesised


def _signature(text: str) -> str:
    return hashlib.sha256(f"{SCRIPT['voice']}|{SCRIPT.get('rate', '+0%')}|{text}".encode()).hexdigest()


async def synthesize(text: str, path: Path, cache: dict[str, str]) -> None:
    signature = _signature(text)
    if path.exists() and cache.get(path.name) == signature:
        return  # same words, same voice → keep the clip
    for attempt in range(1, 6):
        try:
            communicate = edge_tts.Communicate(text, SCRIPT["voice"], rate=SCRIPT.get("rate", "+0%"))
            await communicate.save(str(path))
            cache[path.name] = signature
            return
        except Exception as exc:  # noqa: BLE001 - the TTS service is flaky; back off and retry
            if attempt == 5:
                raise
            delay = 3 * attempt
            print(f"  {path.name}: {exc.__class__.__name__}, retrying in {delay}s ({attempt}/5)")
            await asyncio.sleep(delay)


async def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    cache: dict[str, str] = json.loads(CACHE.read_text()) if CACHE.exists() else {}
    scenes = []
    cursor = 0
    for item in SCRIPT["scenes"]:
        path = OUT_DIR / f"{item['id']}.mp3"
        await synthesize(item["text"], path, cache)
        CACHE.write_text(json.dumps(cache, indent=2))
        audio_seconds = probe_seconds(path)
        lead_in = float(item.get("lead_in_seconds", DEFAULT_LEAD_IN))
        tail = float(item.get("tail_seconds", DEFAULT_TAIL))
        scene_seconds = max(MIN_SCENE_SECONDS, lead_in + audio_seconds + tail)
        duration = round(scene_seconds * FPS)
        scenes.append(
            {
                "id": item["id"],
                "audio": f"audio/narration/{item['id']}.mp3",
                "audioSeconds": round(audio_seconds, 3),
                "leadInFrames": round(lead_in * FPS),
                "from": cursor,
                "durationInFrames": duration,
            }
        )
        print(f"{item['id']:<20} {audio_seconds:6.2f}s speech → {duration / FPS:6.2f}s scene")
        cursor += duration

    TIMELINE.write_text(json.dumps({"fps": FPS, "totalFrames": cursor, "scenes": scenes}, indent=2) + "\n")
    print(f"\nTotal {cursor / FPS:.1f}s ({cursor} frames) → {TIMELINE.relative_to(ROOT)}")


if __name__ == "__main__":
    asyncio.run(main())
