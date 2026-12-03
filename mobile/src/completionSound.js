// completionSound.js — the Android completion chime (v1.6.0, mobile
// parity with desktop/src/completionSound.js per AGENT.md; v1.7.0 rewrites
// the player plumbing after the user-reported "no sound on Android" bug).
//
// User request (2026-12-02): a satisfying chime the user feels when they
// finish a task. User request (2026-12-03): "the sound must only play when
// i click on the button not when i complete the task" — so this module is
// invoked by the "Nice!" tap, never by the completion flow itself.
// User request (2026-12-03 #2): "no sound is played on the android app
// when clicking on nice, must fix this" — root cause (expo/expo#34555):
// on Android RELEASE builds, handing the raw `require()` asset module to
// createAudioPlayer() resolves to a malformed "/file:/data/…" path and the
// native player throws FileNotFoundException — SILENTLY, because every
// failure here is swallowed to never break the completion flow. The v1.7.0
// fix resolves the bundled WAV through expo-asset FIRST (downloaded to the
// app-private filesystem), strips the file:// scheme, and passes the raw
// absolute path to the player — the workaround documented in expo#34555.
//
// Two extra hardening measures (both from upstream expo-audio issues):
//   - setAudioModeAsync is awaited BEFORE the player is created (mode
//     changes after creation were part of the silent-release reports);
//   - the chime WAV is padded to 1.5s: sounds shorter than ~1s are known
//     to fail on their FIRST play on Android (expo/expo#42814) — and since
//     the player is freshly created per celebration (see below), every tap
//     is a first play.
//
// Lifecycle (pre-warm without hoarding — user request 2026-12-03):
//   prepareCompletionSound() is called while the celebration popup is on
//   screen, so the source is resolved and the player exists the instant
//   "Nice!" is tapped. releaseCompletionSound() drops the player when the
//   celebration ends — nothing is cached between celebrations.
//
// Everything degrades to silence: if expo-audio / expo-asset are
// unavailable, or the asset cannot be resolved, playback failures must
// never break the completion flow. That also keeps jest renders silent.

let currentPlayer = null
let expoAudio = null
let modeSet = false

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
 * Resolve the bundled chime WAV into a source the ANDROID player can
 * actually open (expo#34555 workaround). expo-asset copies the bundled
 * file into the app-private filesystem; the file:// scheme is stripped and
 * the raw absolute path handed over as { uri }. Falls back to the raw
 * asset module when expo-asset is unavailable (dev tooling / jest).
 */
async function resolveChimeSource() {
  try {
    // eslint-disable-next-line global-require -- lazy asset resolution
    const { Asset } = require('expo-asset')
    // eslint-disable-next-line global-require -- lazy asset resolution
    const mod = require('../assets/completion-chime.wav')
    const asset = Asset.fromModule(mod)
    if (!asset.downloaded) {
      await asset.downloadAsync()
    }
    const localUri = asset.localUri
    if (typeof localUri === 'string' && localUri.length > 0) {
      // The native layer chokes on the file:// scheme ("/file:/data/…" —
      // expo#34555): pass the raw absolute path instead.
      const rawPath = localUri.replace(/^file:\/\//, '')
      return { uri: rawPath }
    }
  } catch (e) {
    // fall through to the plain module id
  }
  return require('../assets/completion-chime.wav')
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
    // Audio mode BEFORE the player exists (v1.7.0 — mode changes racing a
    // live player were part of the silent-Android reports).
    if (!modeSet && typeof api.setAudioModeAsync === 'function') {
      modeSet = true
      try {
        // chime even when the device is in silent mode (a reward, not an alarm)
        await api.setAudioModeAsync({ playsInSilentMode: true })
      } catch (e) {
        /* best effort — playback does not depend on the mode */
      }
    }
    const source = await resolveChimeSource()
    currentPlayer = api.createAudioPlayer(source)
    // explicit full volume (some OEM states restore players at 0)
    if (currentPlayer && currentPlayer.volume !== undefined) {
      try { currentPlayer.volume = 1 } catch (e) { /* read-only on some builds */ }
    }
    return true
  } catch (e) {
    currentPlayer = null
    return false
  }
}

/**
 * Play the chime (the "Nice!" tap — the very FIRST statement of the tap
 * handler, so it fires the moment of the click, never at animation end).
 * Restarts from the beginning when the player was already used. Returns
 * true when playback was actually issued.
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
    // restart from the top for repeated celebrations: seekTo(0) before
    // play() is the documented replay pattern (expo-audio; the player sits
    // at STATE_ENDED after a finished playback and currentTime setter
    // support differs per platform).
    if (typeof p.seekTo === 'function') {
      try { p.seekTo(0) } catch (e) { /* best effort */ }
    } else if (typeof p.currentTime === 'number' && p.currentTime > 0) {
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
