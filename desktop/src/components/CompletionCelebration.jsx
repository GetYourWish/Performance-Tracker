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
// User request (2026-12-03 #2 — v1.7.0):
//   - "no need to have the blurry overlay" → NO dim/blur scrim at all: the
//     card floats over the UI (the app behind stays visible and, once
//     "Nice!" is clicked, instantly fully interactive).
//   - "the pointers are not necessary anymore just get rid of them but give
//     the main horizontal line a bit of a vibrant color too" → the pointer
//     notches are gone; the contribution bar's track is now a vibrant
//     violet→pink→amber gradient.
//   - "make the completion sound play the moment we click on the button not
//     when the animation stops" → playCompletionSound() is the FIRST
//     statement of the click handler, scheduled before the confetti DOM is
//     even mounted, and never at animation end.
//   - "the confetti is gone but even then the overlay remains and stops me
//     from doing anything" → while the storm flies, ONLY the
//     pointer-events:none confetti layer remains (no overlay, no scrim,
//     nothing that can block a click); it self-cleans after the storm.
//
// The bar's full width = the day's TOTAL score AFTER this task; the final
// segment = this task's contribution. In the user's example: 15 added to
// 45 → day total 60, segment = 15/60 = 25% of the line.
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

  // The ONLY exit (user request 2026-12-03): the "Nice!" button click. The
  // chime is issued as the VERY FIRST statement of the handler — the exact
  // moment of the click, before the confetti DOM mounts, never when the
  // animation stops. The card vanishes immediately, the storm takes the
  // screen through a pointer-events:none layer that blocks NOTHING, and the
  // layer removes itself once the last piece has finished rising.
  const handleNice = () => {
    if (bursting) return
    playCompletionSound()
    setBursting(true)
    burstTimerRef.current = setTimeout(() => {
      burstTimerRef.current = null
      onDone()
    }, plan.durationMs)
  }

  // v1.7.0 — two mutually exclusive states, so NOTHING lingers:
  //   not bursting → the persistent card, floating with NO scrim/overlay
  //                  (user request 2026-12-03 #2);
  //   bursting     → ONLY the confetti storm on a fixed,
  //                  pointer-events:none layer that cannot block a single
  //                  click — the app is fully interactive while it flies,
  //                  and the layer unmounts after the last piece (onDone).
  if (bursting) {
    return (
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
    )
  }

  return (
    <div className="celebration-overlay" role="dialog" aria-label={title}>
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

        {/* horizontal contribution visualization: [ vibrant track |## this task ##| ]
            v1.7.0: no more pointer notches (user request 2026-12-03 #2) —
            the main line itself is now a vibrant violet→pink→amber gradient. */}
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
            />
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
    </div>
  )
}

export default CompletionCelebration
