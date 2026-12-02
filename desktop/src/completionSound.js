// completionSound.js — the satisfying completion chime (v1.5.0).
//
// User request (2026-12-02): "make a sound when a task is completed. this
// is also important but a good sound because addictive and the user must
// feel satisfied when they finish their task."
//
// Design notes (why this sound): the classic "reward" chime is a MAJOR
// arpeggio — here C5 → E5 → G5 → C6 — with each note ringing out in a soft
// exponential decay and a faint octave-partner shimmering above it. Major
// thirds are perceived as inherently pleasant/uplifting, the fast ascending
// contour reads as "success", and the short total length (~0.9s) keeps it
// crisp instead of cloying. Everything is synthesized with Web Audio
// oscillators (zero assets, instant playback) and gently detuned so it
// sounds like a bell rather than a raw sine.
//
// Purity: no assets, no network, no globals at import time. Falls back to
// silence (returns false) when Web Audio is unavailable (jsdom tests, very
// old Electron) — the completion flow must never break because of audio.

// Lazily-created shared AudioContext (browsers/Electron limit how many
// contexts may exist; one is reused for every chime).
let sharedContext = null

function getAudioContext() {
  if (typeof window === 'undefined') return null
  const Ctor = window.AudioContext || window.webkitAudioContext
  if (!Ctor) return null
  if (!sharedContext) {
    try {
      sharedContext = new Ctor()
    } catch (e) {
      return null
    }
  }
  // Chrome suspends contexts until a user gesture; completing a task IS a
  // click, so this resume is allowed and instant.
  if (sharedContext.state === 'suspended' && typeof sharedContext.resume === 'function') {
    sharedContext.resume().catch(() => {})
  }
  return sharedContext
}

// One ringing bell-ish note: fundamental + quiet octave shimmer, quick
// attack, exponential release.
function ringNote(ctx, destination, frequency, startAt, duration, peakGain) {
  const gain = ctx.createGain()
  gain.gain.setValueAtTime(0.0001, startAt)
  gain.gain.exponentialRampToValueAtTime(peakGain, startAt + 0.012)
  gain.gain.exponentialRampToValueAtTime(0.0001, startAt + duration)

  // Fundamental — triangle wave: a bit brighter than sine, still soft.
  const osc = ctx.createOscillator()
  osc.type = 'triangle'
  osc.frequency.setValueAtTime(frequency, startAt)
  // Tiny upward glissando (2 cents) gives the "ding" sparkle.
  osc.frequency.exponentialRampToValueAtTime(frequency * 1.002, startAt + duration)

  // Octave partner at low gain — the shimmer that makes it feel expensive.
  const shimmer = ctx.createOscillator()
  shimmer.type = 'sine'
  shimmer.frequency.setValueAtTime(frequency * 2, startAt)
  const shimmerGain = ctx.createGain()
  shimmerGain.gain.setValueAtTime(peakGain * 0.28, startAt)
  shimmerGain.gain.exponentialRampToValueAtTime(0.0001, startAt + duration * 0.7)

  osc.connect(gain)
  shimmer.connect(shimmerGain)
  shimmerGain.connect(gain)
  gain.connect(destination)

  osc.start(startAt)
  shimmer.start(startAt)
  osc.stop(startAt + duration + 0.05)
  shimmer.stop(startAt + duration + 0.05)
}

// Play the completion chime. Returns true when audio was actually played.
export function playCompletionSound() {
  const ctx = getAudioContext()
  if (!ctx) return false
  try {
    // Gentle master limiter so multiple rapid completions never clip.
    const master = ctx.createGain()
    master.gain.setValueAtTime(0.9, ctx.currentTime)
    master.connect(ctx.destination)

    const t0 = ctx.currentTime + 0.02
    // C5, E5, G5 then C6 — ascending major arpeggio, staggered 90ms.
    ringNote(ctx, master, 523.25, t0, 0.55, 0.22)        // C5
    ringNote(ctx, master, 659.25, t0 + 0.09, 0.55, 0.22) // E5
    ringNote(ctx, master, 783.99, t0 + 0.18, 0.55, 0.22) // G5
    ringNote(ctx, master, 1046.5, t0 + 0.27, 0.85, 0.26) // C6 (the pay-off)
    return true
  } catch (e) {
    return false
  }
}
