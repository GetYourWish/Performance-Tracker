// CompletionCelebration.jsx — the post-completion reward popup (v1.5.0,
// behavior reworked in v1.6.0).
//
// User request (2026-12-02): "display a message after task completion
// saying: (task category) task completed! for example if i did a health
// task it should say: Health task completed! it should come on a medium
// sized popup. and shows the current score of the day with the score the
// task has being able to add. then a small visualization that is horizontal
// showing how much of the whole daily score it has contributed to ..."
//
// User request (2026-12-03) — v1.6.0 behavior:
//   - "the pop should not disappear unless i click on the button it comes
//     with" → NO auto-dismiss, NO overlay-click dismiss. The only way out
//     is the "Nice!" button.
//   - "the sound must only play when i click on the button not when i
//     complete the task" → the chime moved from popup-mount to the
//     "Nice!" click.
//   - "when we click on the button which now has 'Nice!' the app should
//     display an animation" → a difficulty-scaled confetti storm rising
//     bottom-to-top (see confetti.js).
//   - "the program prepares the animation while the pop up first comes up
//     so that when the user click on the button the animation is already
//     here to be displayed. but DO NOT create something would be cached
//     and hoarded" → the plan is computed once on popup mount into local
//     state (pre-warmed), rendered instantly on the click, and dropped
//     with the component when the celebration ends. Nothing lives at
//     module level, nothing survives the celebration.
//
// The bar's full width = the day's TOTAL score AFTER this task; the final
// segment (with pointer notches on both ends) = this task's contribution.
// In the user's example: 15 added to 45 → day total 60, segment = 15/60 =
// 25% of the line.
import { useEffect, useMemo, useRef, useState } from 'react'
import { playCompletionSound } from '../completionSound'
import { buildConfettiPlan, difficultyIntensity } from '../confetti'

function formatPts(n) {
  return `${Math.round(n * 100) / 100} pts`
}

function CompletionCelebration({ celebration, onDone }) {
  const { categoryName, finalScore, dayBefore, dayAfter } = celebration

  // v1.6.0 pre-warm: the confetti plan is computed ONCE while the popup is
  // on screen so the burst is ready to render the very frame "Nice!" is
  // clicked. It is per-popup state — released with the component, never
  // stored outside it (no cache, no hoarding; every burst is fresh).
  const [bursting, setBursting] = useState(false)
  const burstTimerRef = useRef(null)

  const plan = useMemo(
    () =>
      buildConfettiPlan({
        intensity: difficultyIntensity({
          value: celebration.difficultyValue,
          min: celebration.difficultyMin,
          max: celebration.difficultyMax
        })
      }),
    [celebration]
  )

  // Cleanup only — no auto-dismiss timer exists anymore (the popup stays
  // until "Nice!" is clicked; user request 2026-12-03).
  useEffect(
    () => () => {
      if (burstTimerRef.current) clearTimeout(burstTimerRef.current)
    },
    []
  )

  // Guard: a zero/negative day total can only come from a zero-point task;
  // show the segment as a hairline instead of dividing by zero.
  const safeTotal = dayAfter > 0 ? dayAfter : 1
  const segmentPct = Math.max(
    (finalScore / safeTotal) * 100,
    finalScore > 0 ? 2 : 0
  )
  const restPct = Math.max(100 - segmentPct, 0)
  const wholePct = Math.round((finalScore / safeTotal) * 100)

  // "(task category) task completed !" — e.g. "Health task completed !"
  // (user request 2026-12-02). Uncategorized tasks get the plain
  // "Task completed !" (no doubled word).
  const title = categoryName ? `${categoryName} task completed !` : 'Task completed !'

  // The ONLY exit (user request 2026-12-03): the "Nice!" button click —
  // chime + confetti burst. The card vanishes immediately and the storm
  // takes the screen; the whole celebration cleans itself up once the last
  // piece has finished rising.
  const handleNice = () => {
    if (bursting) return
    setBursting(true)
    playCompletionSound()
    burstTimerRef.current = setTimeout(() => {
      burstTimerRef.current = null
      onDone()
    }, plan.durationMs)
  }

  return (
    <div className="celebration-overlay" role="dialog" aria-label={title}>
      {!bursting && (
        <div className="celebration-popup">
        {/* title row */}
        <h3 className="celebration-title">{title}</h3>

        {/* day score row */}
        <div className="celebration-score-row">
          <span className="celebration-day-score">
            Today: <strong>{formatPts(dayAfter)}</strong>
          </span>
          <span className="celebration-task-chip">+{formatPts(finalScore)}</span>
        </div>

        {/* horizontal contribution visualization: [ rest of today |## this task ##| ] */}
        <div className="celebration-bar" aria-hidden="true">
          {restPct > 0 && (
            <div
              className="celebration-bar-rest"
              style={{ width: `${restPct}%` }}
            />
          )}
          {finalScore > 0 && (
            <div
              className="celebration-bar-segment"
              style={{ width: `${segmentPct}%` }}
            >
              {/* pointers on BOTH ends of the segment — the extremities
                  of this task's contribution */}
              <span className="celebration-pointer celebration-pointer-left" />
              <span className="celebration-pointer celebration-pointer-right" />
            </div>
          )}
        </div>

        <div className="celebration-bar-caption">
          <span className="celebration-bar-share">{wholePct}% of today's score</span>
          <span className="celebration-bar-detail">
            {formatPts(finalScore)} of {formatPts(dayAfter)}
            {dayBefore > 0 ? ` (was ${formatPts(dayBefore)})` : ''}
          </span>
        </div>

        <button className="celebration-close-btn" onClick={handleNice}>
          Nice!
        </button>
        </div>
      )}

      {/* v1.6.0 — the confetti storm. Pure CSS keyframe animation over the
          pre-built plan: each piece rises from the bottom edge to above the
          top (≈115vh) with its own drift, spin and stagger, so a
          max-difficulty task fills almost the whole screen. Rendered only
          while bursting; unmounting the overlay releases every piece —
          nothing is kept for the next celebration. */}
      {bursting && (
        <div className="confetti-overlay" aria-hidden="true">
          {plan.pieces.map((p, i) => (
            <span
              key={i}
              className={`confetti-piece${p.round ? ' confetti-piece-round' : ''}`}
              style={{
                left: `${p.left}%`,
                width: `${p.width}px`,
                height: `${p.height}px`,
                backgroundColor: p.color,
                animationDuration: `${p.duration}s`,
                animationDelay: `${p.delay}s`,
                // consumed by the confetti-rise keyframes
                ['--confetti-dx']: `${p.dx}vw`,
                ['--confetti-spin']: `${p.spin}deg`,
                ['--confetti-sway']: `${p.sway * 16}px`
              }}
            />
          ))}
        </div>
      )}
    </div>
  )
}

export default CompletionCelebration
