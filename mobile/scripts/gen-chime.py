#!/usr/bin/env python3
"""Synthesize the completion chime WAV for the Android app.

Same musical design as the desktop Web Audio chime (desktop/src/completionSound.js):
a C5-E5-G5-C6 ascending major arpeggio, bell-like exponential decay, a soft
octave shimmer above each note, gently detuned fundamentals. ~1.2s of
sound + padding to 1.5s total.
Output: mobile/assets/completion-chime.wav (16-bit PCM mono, 44.1kHz).

TOTAL is 1.5s DELIBERATELY (v1.7.0): the chime itself ends at ~1.12s, but
Android expo-audio is known to fail on the FIRST play of sounds shorter
than ~1 second (expo/expo#42814) — and since the app creates a fresh player
per celebration (no hoarding), every "Nice!" tap is a first play. The
0.4s of trailing silence costs nothing audible and buys that safety margin.
"""
import math
import wave

SR = 44100
OUT = __file__.replace("scripts/gen-chime.py", "assets/completion-chime.wav")

# (frequency, start seconds, duration, peak gain)
NOTES = [
    (523.25, 0.00, 0.55, 0.30),   # C5
    (659.25, 0.09, 0.55, 0.30),   # E5
    (783.99, 0.18, 0.55, 0.30),   # G5
    (1046.50, 0.27, 0.85, 0.35),  # C6 (the pay-off)
]
TOTAL = 1.5  # >= 1s always — see module docstring (expo/expo#42814)
# tiny 2-cent upward glissando sparkle per note (desktop parity)
GLISS = 1.002


def sample(t):
    v = 0.0
    for freq, start, dur, peak in NOTES:
        lt = t - start
        if lt < 0 or lt > dur + 0.05:
            continue
        # quick attack (12ms), exponential bell release
        attack = min(1.0, lt / 0.012)
        release = math.exp(-4.2 * lt / dur)
        env = attack * release
        if lt > dur:
            env *= max(0.0, 1.0 - (lt - dur) / 0.05)
        f = freq * (1.0 + (GLISS - 1.0) * lt / dur)
        ph = 2.0 * math.pi * f * lt
        # triangle-ish fundamental (odd harmonics 1/1, 1/9, 1/25)
        fundamental = math.sin(ph) + math.sin(3 * ph) / 9.0 + math.sin(5 * ph) / 25.0
        # faint octave shimmer partner
        shimmer = 0.28 * math.sin(2 * ph) * math.exp(-5.5 * lt / dur)
        v += peak * env * (fundamental + shimmer)
    return v


def main():
    n = int(SR * TOTAL)
    frames = bytearray()
    for i in range(n):
        v = sample(i / SR)
        # gentle soft-clip ceiling
        if v > 0.92:
            v = 0.92
        elif v < -0.92:
            v = -0.92
        frames += int(v * 32767).to_bytes(2, byteorder="little", signed=True)
    with wave.open(OUT, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(bytes(frames))
    print(f"wrote {OUT}: {n} samples, {TOTAL}s")


if __name__ == "__main__":
    main()
