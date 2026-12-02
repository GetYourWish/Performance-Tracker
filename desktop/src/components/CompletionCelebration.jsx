// CompletionCelebration.jsx — the post-completion reward popup (v1.5.0).
//
// User request (2026-12-02):
//   "display a message after task completion saying: (task category) task
//   completed! for example if i did a health task it should say: Health
//   task completed! it should come on a medium sized popup. and shows the
//   current score of the day with the score the task has being able to
//   add. then a small visualization that is horizontal showing how much of
//   the whole daily score it has contributed to, for example if the task
//   got a 15 points score but we are on 45 points this task will be
//   highlighted on that horizontal line holding 25% with a pointer on both
//   ends to show the extremities of the task in the visualization and
//   signify how much was done thanks to it in grand scheme of the day."
//
// The bar's full width = the day's TOTAL score AFTER this task; the final
// segment (with pointer notches on both ends) = this task's contribution.
// In the user's example: 15 added to 45 → day total 60, segment = 15/60 =
// 25% of the line. The sound plays once on mount (see completionSound.js).
import { useEffect, useRef } from 'react'
import { playCompletionSound } from '../completionSound'

const AUTO_DISMISS_MS = 6000

function formatPts(n) {
  return `${Math.round(n * 100) / 100} pts`
}

function CompletionCelebration({ celebration, onDone }) {
  const { categoryName, finalScore, dayBefore, dayAfter } = celebration

  // The chime + the auto-dismiss timer are fired exactly once per popup.
  // The timer ref is cleared on unmount so a dismissed popup never fires
  // late (and tests never leak timers).
  const timerRef = useRef(null)
  useEffect(() => {
    playCompletionSound()
    timerRef.current = setTimeout(onDone, AUTO_DISMISS_MS)
    return () => clearTimeout(timerRef.current)
    // onDone is intentionally NOT a dep: the popup must not restart its
    // timer because a parent re-rendered with a fresh callback identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [celebration])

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

  return (
    <div
      className="celebration-overlay"
      onClick={onDone}
      role="dialog"
      aria-modal="false"
      aria-label={title}
    >
      <div
        className="celebration-popup"
        onClick={(e) => e.stopPropagation()}
      >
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

        <button className="celebration-close-btn" onClick={onDone}>
          Nice
        </button>
      </div>
    </div>
  )
}

export default CompletionCelebration
