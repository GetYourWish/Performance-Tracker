// confetti.js — the difficulty-scaled celebration burst (v1.6.0).
//
// User request (2026-12-03): "when we click on the button which now has
// 'Nice!' the app should display an animation. basically, i need a dynamic
// animation when a task is completed based on how much points it has
// gotten, for example the algorithm must calculate from the most to the
// least points in regards of difficulty meaning it should go to
// 'Difficulties' see the lowest value and the highest value then based on
// the actual value provided to the task that was just completed and the
// more it was difficult the more confetti is filling the screen. so the way
// this animation works is that almost around the whole screen is filled
// with confetti coming from the bottom to the top. the least value a task
// has the least confetti it gets. also to not have any lagging it would be
// great if the program prepares the animation while the pop up first comes
// up so that when the user click on the button the animation is already
// here to be displayed. but DO NOT create something would be cached and
// hoarded."
//
// Design:
//   intensity = the completed task's difficulty points, normalized inside
//   the [lowest, highest] point values of the Difficulties list (0 = easiest
//   possible, 1 = hardest possible). The plan builder turns that into a
//   particle count, size range and emission duration — the hardest tasks
//   fill almost the whole screen with confetti rising bottom-to-top, the
//   easiest tasks get a sparse sprinkle.
//
// NO CACHING: `buildConfettiPlan` is a pure per-popup computation whose
// result lives in the popup's component state and is dropped with it when
// the celebration ends. Nothing is memoized at module level, nothing
// accumulates between celebrations — building a plan is a few hundred
// Math.random() calls (~microseconds), so pre-warming costs nothing while
// the popup is on screen and every burst is freshly generated.

const CONFETTI_MIN_COUNT = 45
const CONFETTI_MAX_COUNT = 170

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
 * Returns { pieces, durationMs, totalCount } — `pieces` are plain data
 * consumed by the DOM/CSS renderer (left %, size, color, delay, duration,
 * horizontal drift, spin). durationMs = the total time from burst start
 * until the LAST piece has finished rising (the renderer removes the
 * overlay after this).
 */
export function buildConfettiPlan({ intensity = 0, rng = Math.random } = {}) {
  const t = Math.min(Math.max(intensity, 0), 1)
  const count = Math.round(CONFETTI_MIN_COUNT + t * (CONFETTI_MAX_COUNT - CONFETTI_MIN_COUNT))

  // Harder tasks: bigger flakes and a longer, fuller storm so the screen
  // stays filled; easiest tasks: small short sprinkle.
  const sizeMin = 6 + t * 3
  const sizeMax = 9 + t * 5
  const riseMin = 2.1 + t * 0.5
  const riseMax = 3.2 + t * 0.9

  const pieces = []
  for (let i = 0; i < count; i++) {
    const size = sizeMin + rng() * (sizeMax - sizeMin)
    const delay = rng() * (0.9 + t * 0.9) // staggered emission from the bottom
    const duration = riseMin + rng() * (riseMax - riseMin)
    pieces.push({
      // start position across the full width (bottom edge)
      left: rng() * 100,
      // flake geometry — rectangles and ribbons (rounded), no circles:
      // rectangle confetti reads clearly while spinning
      width: Math.round(size * (1.1 + rng() * 0.9)),
      height: Math.round(size * (rng() < 0.7 ? 1.7 : 1.0)),
      round: rng() < 0.35,
      color: CONFETTI_COLORS[Math.floor(rng() * CONFETTI_COLORS.length)],
      // motion — rise bottom→top over ~115vh, drift sideways while rising
      delay,
      duration,
      dx: (rng() * 2 - 1) * (12 + t * 30), // vw
      spin: (rng() < 0.5 ? -1 : 1) * (180 + rng() * (360 + t * 540)), // deg
      sway: 1 + rng() * 2 // swing amplitude multiplier
    })
  }

  const durationMs = Math.ceil((0.9 + t * 0.9 + riseMax) * 1000) + 150
  return { pieces, durationMs, totalCount: count }
}
