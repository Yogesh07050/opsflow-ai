#!/usr/bin/env python3
"""Procedurally generated ambient underscore (royalty-free by construction).

    uv run --with numpy python scripts/generate-music.py

Writes public/audio/music.wav (stereo, 44.1 kHz, ~3 minutes). A slow pad over an
A-minor progression with a soft bell motif and a breath of filtered noise — meant to sit
quietly under narration. Replace the file with a licensed track any time; the
composition only expects public/audio/music.wav.
"""

from __future__ import annotations

import wave
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "public" / "audio" / "music.wav"

SR = 44_100
import json as _json

# Long enough for the whole film: derived from the narration timeline (plus a tail), never shorter than 200 s.
_TIMELINE = Path(__file__).resolve().parents[1] / "src" / "timeline.json"
SECONDS = max(200, int(_json.loads(_TIMELINE.read_text())["totalFrames"] / 30) + 6) if _TIMELINE.exists() else 200
CHORD_SECONDS = 8.0
rng = np.random.default_rng(7)

# A2 C3 E3 A3 | F2 A2 C3 F3 | C3 E3 G3 C4 | G2 B2 D3 G3  (Hz)
PROGRESSION = [
    [110.00, 130.81, 164.81, 220.00],
    [87.31, 110.00, 130.81, 174.61],
    [130.81, 164.81, 196.00, 261.63],
    [98.00, 123.47, 146.83, 196.00],
]


def lowpass(signal: np.ndarray, cutoff_hz: float) -> np.ndarray:
    spectrum = np.fft.rfft(signal)
    freqs = np.fft.rfftfreq(signal.size, 1 / SR)
    # Gentle roll-off instead of a brick wall.
    gain = 1 / (1 + (freqs / cutoff_hz) ** 4)
    return np.fft.irfft(spectrum * gain, n=signal.size)


def pad_voice(freq: float, t: np.ndarray, detune: float, phase: float) -> np.ndarray:
    out = np.zeros_like(t)
    for k in range(1, 6):
        amp = 1 / (k**1.7)
        out += amp * np.sin(2 * np.pi * freq * detune * k * t + phase * k)
    return out


def chord_envelope(t: np.ndarray, start: float, end: float, fade: float = 2.2) -> np.ndarray:
    env = np.clip((t - start) / fade, 0, 1) * np.clip((end - t) / fade, 0, 1)
    return np.sin(env * np.pi / 2) ** 2  # smooth


def render() -> np.ndarray:
    t = np.arange(int(SECONDS * SR)) / SR
    left = np.zeros_like(t)
    right = np.zeros_like(t)

    # Pad layer: each chord fades in/out, two detuned voices per note, spread L/R.
    chord_count = int(np.ceil(SECONDS / CHORD_SECONDS))
    for i in range(chord_count):
        chord = PROGRESSION[i % len(PROGRESSION)]
        start, end = i * CHORD_SECONDS - 1.0, (i + 1) * CHORD_SECONDS + 1.0
        env = chord_envelope(t, start, end)
        for j, freq in enumerate(chord):
            phase = rng.uniform(0, 2 * np.pi)
            voice_l = pad_voice(freq, t, 1 - 0.0022, phase) + 0.5 * np.sin(2 * np.pi * freq / 2 * t)
            voice_r = pad_voice(freq, t, 1 + 0.0022, phase + 0.7) + 0.5 * np.sin(2 * np.pi * freq / 2 * t)
            weight = 0.9 if j in (0, 3) else 0.7
            left += weight * env * voice_l
            right += weight * env * voice_r

    # Slow amplitude breathing so the pad never sounds static.
    breathe = 0.85 + 0.15 * np.sin(2 * np.pi * t / 23.0)
    left *= breathe
    right *= breathe

    # Bell motif: one soft note every two bars, alternating sides, upper octave of the chord.
    bell_l = np.zeros_like(t)
    bell_r = np.zeros_like(t)
    step = CHORD_SECONDS / 2
    for n in range(int(SECONDS / step)):
        onset = n * step + 0.25
        chord = PROGRESSION[int(onset // CHORD_SECONDS) % len(PROGRESSION)]
        freq = chord[(n * 2 + 1) % 4] * 4
        idx = int(onset * SR)
        length = int(2.4 * SR)
        if idx + length > t.size:
            break
        tt = np.arange(length) / SR
        tone = (np.sin(2 * np.pi * freq * tt) + 0.3 * np.sin(2 * np.pi * freq * 2.01 * tt)) * np.exp(-tt * 2.1)
        tone *= np.clip(tt / 0.01, 0, 1)
        if n % 2 == 0:
            bell_l[idx : idx + length] += tone * 0.22
            bell_r[idx : idx + length] += tone * 0.12
        else:
            bell_l[idx : idx + length] += tone * 0.12
            bell_r[idx : idx + length] += tone * 0.22

    # Air: very quiet filtered noise with a slow swell.
    air = lowpass(rng.standard_normal(t.size), 900.0)
    air *= 0.012 * (0.6 + 0.4 * np.sin(2 * np.pi * t / 31.0 + 1.0))

    left = lowpass(left, 2600.0) * 0.08 + bell_l + air
    right = lowpass(right, 2600.0) * 0.08 + bell_r + air

    stereo = np.stack([left, right], axis=1)
    stereo = np.tanh(stereo * 1.4) / 1.4  # soft limiter

    # Normalise to a quiet underscore level and shape the ends.
    rms = np.sqrt(np.mean(stereo**2))
    stereo *= (10 ** (-20 / 20)) / rms
    fade_in = np.clip(t / 3.0, 0, 1)[:, None]
    fade_out = np.clip((SECONDS - t) / 5.0, 0, 1)[:, None]
    stereo *= fade_in * fade_out
    return np.clip(stereo, -0.98, 0.98)


def main() -> None:
    OUT.parent.mkdir(parents=True, exist_ok=True)
    audio = render()
    pcm = (audio * 32767).astype(np.int16)
    with wave.open(str(OUT), "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(pcm.tobytes())
    print(f"wrote {OUT.relative_to(ROOT)} ({SECONDS}s, peak {np.abs(audio).max():.2f})")


if __name__ == "__main__":
    main()
