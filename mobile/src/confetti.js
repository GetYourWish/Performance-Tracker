// confetti.js — the difficulty-scaled celebration burst for Android
// (v1.6.0, mobile parity with desktop/src/confetti.js per AGENT.md).
//
// User request (2026-12-03): "when we click on the button which now has
// 'Nice!' the app should display an animation. basically, i need a dynamic
// animation when a task is completed based on how much points it has
// gotten, for example the algorithm must calculate from the most to the
// least points in regards of difficulty meaning it should go to
// 'Difficulties' see the lowest value and the highest value then based on
// the actual value provided to the task that was just completed and the
// more it was difficult the more confetti is filling the the screen. so
// the way this animation works is that almost around the whole screen is
// filled with confetti coming from the bottom to the top. the least value
// a task has the least confetti it gets. also to not have any lagging it
// would be great if the program prepares the animation while the pop up
// first comes up so that when the user click on the button the animation
// is already here to be displayed. but DO NOT create something would be
// cached and hoarded."
//
// The plan is a per-popup computation handed to the Animated-driven
// renderer in components/CompletionCelebration.js: pieces are plain data
// (position, size, color, delay/span fractions, drift, spin) plus one
// shared progress value — the storm is fully prepared while the popup is
// visible and starts INSTANTLY on the "Nice!" tap. Nothing is stored at
// module level; each celebration builds a fresh plan that is dropped with
// the popup.
//
// Piece counts are tuned for React Native (each piece is an Animated.View):
// the hardest task gets ~90 simultaneously flying pieces — nearly the whole
// screen filled — while the easiest gets a light ~20-piece sprinkle.

const CONFETTI_MIN_COUNT = 20
const CONFETTI_MAX_COUNT = 90

// Palette — celebratory, readable on both light and dark themes.
const CONFETTI_COLORS = [
  '#f59e0b', // amber
  '#fbbf24', // gold
  '#f472b6', // pink
  '#ec4899', // magenta
  '#a78bfa', // violet
  '#38bdf8', // sky
  '#4ade80', // green
  '#fb7185' // rose
]

// Normalized difficulty 0..1 within the Difficulties point range.
// Degenerate ranges (single difficulty / missing values) map to 1: the
// task's difficulty IS both the floor and the ceiling of what exists.
export function difficultyIntensity({ value, min, max } = {}) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0
  if (typeof min !== 'number' || typeof max !== 'number' || !Number.isFinite(min) || !Number.isFinite(max)) {
    return 1
  }
  if (max <= min) return 1
  const t = (value - min) / (max - min)
  return Math.min(Math.max(t, 0), 1)
}

// Difficulty point range across the WHOLE Difficulties list (every entry,
// not just active ones — the list is what the user curates in Settings).
export function difficultyRange(difficulties) {
  const scores = (Array.isArray(difficulties) ? difficulties : [])
    .map(d => (d && typeof d.score === 'number' ? d.score : NaN))
    .filter(Number.isFinite)
  if (scores.length === 0) return { min: null, max: null }
  return { min: Math.min(...scores), max: Math.max(...scores) }
}

/**
 * Build ONE confetti burst plan. Pure: same inputs + rng → same plan.
 * `rng` defaults to Math.random (per-popup fresh, never stored).
 * Returns { pieces, durationMs, totalCount }. Each piece carries its
 * emission window as FRACTIONS of the total duration (delayFrac /
 * spanFrac ≥ 0.1 so every Animated interpolation range stays strictly
 * increasing) — the renderer drives ONE Animated.Value 0→1 and each piece
 * interpolates its own transforms inside its window.
 */
export function buildConfettiPlan({ intensity = 0, width = 360, height = 640, rng = Math.random } = {}) {
  const t = Math.min(Math.max(intensity, 0), 1)
  const count = Math.round(CONFETTI_MIN_COUNT + t * (CONFETTI_MAX_COUNT - CONFETTI_MIN_COUNT))

  // Harder tasks: bigger flakes, a longer fuller storm (screen stays
  // filled), wider drift. Easiest tasks: small short sprinkle.
  const sizeMin = 5 + t * 3
  const sizeMax = 8 + t * 5
  const riseMin = 1.6 + t * 0.5
  const riseMax = 2.4 + t * 0.8
  const spread = 0.55 + t * 0.35 // fraction of duration with live pieces

  const pieces = []
  for (let i = 0; i < count; i++) {
    const size = sizeMin + rng() * (sizeMax - sizeMin)
    const rise = riseMin + rng() * (riseMax - riseMin)
    // emission point: uniform within the spread window; span kept above 10%
    // of the total so the interpolation input ranges stay monotonic
    let delayFrac = rng() * spread
    let spanFrac = Math.max(0.12, rise / (riseMax + spread))
    if (delayFrac + spanFrac > 0.98) {
      delayFrac = Math.max(0, 0.98 - spanFrac)
    }
    pieces.push({
      // start position across the full width (bottom edge)
      leftPct: rng() * 100,
      // flake geometry — rectangles (ribbons) and a few rounded squares
      width: Math.round(size * (1.1 + rng() * 0.9)),
      height: Math.round(size * (rng() < 0.7 ? 1.7 : 1.0)),
      round: rng() < 0.35,
      color: CONFETTI_COLORS[Math.floor(rng() * CONFETTI_COLORS.length)],
      // motion — rise bottom→top over the full screen height, drift + spin
      delayFrac,
      spanFrac,
      dx: (rng() * 2 - 1) * (10 + t * 40), // px drift while rising
      spin: (rng() < 0.5 ? -1 : 1) * (180 + rng() * (360 + t * 540)) // deg
    })
  }

  const durationMs = Math.ceil((riseMax + spread + 0.35) * 1000)
  return { pieces, durationMs, totalCount: count, width, height }
}
