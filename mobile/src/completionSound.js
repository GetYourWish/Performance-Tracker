// completionSound.js — the Android completion chime (v1.6.0, mobile
// parity with desktop/src/completionSound.js per AGENT.md).
//
// User request (2026-12-02): a satisfying chime the user feels when they
// finish a task. User request (2026-12-03): "the sound must only play when
// i click on the button not when i complete the task" — so this module is
// invoked by the "Nice!" button, never by the completion flow itself.
//
// The desktop synthesizes the chime with Web Audio (no asset). React
// Native has no Web Audio, so the SAME musical design (a C5-E5-G5-C6
// ascending major arpeggio with bell-like exponential decay and an octave
// shimmer — see scripts/gen-chime.py in the repository history) is bundled
// as a small WAV asset and played through expo-audio.
//
// Lifecycle (pre-warm without hoarding — user request 2026-12-03):
//   prepareCompletionSound() is called while the celebration popup is on
//   screen, so the player exists and playback starts the instant "Nice!"
//   is tapped. releaseCompletionSound() drops the player when the
//   celebration ends — nothing is cached between celebrations.
//
// Everything degrades to silence: if expo-audio is unavailable, the asset
// cannot be loaded, or playback throws, the completion flow must never
// break because of audio. That also keeps jest renders silent.

let currentPlayer = null
let expoAudio = null
let modeSet = false
// lazily-resolved asset: require() of the WAV is static in the bundle;
// resolving it at call time keeps import-time side effects at zero
let chimeAsset = null

function loadExpoAudio() {
  if (expoAudio !== null) return expoAudio
  try {
    // eslint-disable-next-line global-require -- intentional lazy load with graceful fallback
    expoAudio = require('expo-audio')
  } catch (e) {
    expoAudio = false
  }
  return expoAudio
}

/**
 * Pre-warm the player while the popup is visible (so the "Nice!" tap is
 * instant). Safe to call repeatedly; no-op without expo-audio.
 */
export async function prepareCompletionSound() {
  const api = loadExpoAudio()
  if (!api || typeof api.createAudioPlayer !== 'function') return false
  if (currentPlayer) return true
  try {
    if (!chimeAsset) {
      // eslint-disable-next-line global-require -- lazy asset resolution
      chimeAsset = require('../assets/completion-chime.wav')
    }
    currentPlayer = api.createAudioPlayer(chimeAsset)
    // chime even when the device is in silent mode (a reward, not an alarm)
    if (!modeSet && typeof api.setAudioModeAsync === 'function') {
      modeSet = true
      api.setAudioModeAsync({ playsInSilentMode: true }).catch(() => {})
    }
    return true
  } catch (e) {
    currentPlayer = null
    return false
  }
}

/**
 * Play the chime (the "Nice!" tap). Restarts from the beginning when the
 * player was already used. Returns true when playback was actually issued.
 */
export function playCompletionSound() {
  if (!currentPlayer) {
    // popup was never pre-warmed (very fast tap before prepare resolved)
    prepareCompletionSound().then(ok => {
      if (ok) startPlayer()
    })
    return false
  }
  return startPlayer()
}

function startPlayer() {
  const p = currentPlayer
  if (!p) return false
  try {
    // restart from the top for repeated celebrations
    if (typeof p.currentTime === 'number' && p.duration && p.currentTime > 0) {
      try { p.currentTime = 0 } catch (e) { /* best effort seek */ }
    }
    if (typeof p.play === 'function') p.play()
    return true
  } catch (e) {
    return false
  }
}

/**
 * Drop the pre-warmed player (celebration over). NO persistent cache:
 * nothing survives the celebration.
 */
export function releaseCompletionSound() {
  try {
    if (currentPlayer && typeof currentPlayer.release === 'function') {
      currentPlayer.release()
    }
  } catch (e) {
    /* release is best-effort */
  }
  currentPlayer = null
}
