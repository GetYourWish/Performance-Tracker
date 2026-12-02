// v1.6.0 feature tests — the user-requested behavior changes from
// 2026-12-03:
//
//   P1  the celebration popup NEVER auto-dismisses — the only exit is the
//       "Nice!" button (no timer, no overlay click)
//   S1  the chime plays when "Nice!" is CLICKED, not when the task is
//       completed / the popup mounts
//   F1  the confetti burst is difficulty-scaled: the task's difficulty
//       points are normalized inside the [lowest, highest] point values of
//       the Difficulties list — hardest ⇒ almost the whole screen, easiest
//       ⇒ the least confetti
//   F2  the plan is PRE-WARMED while the popup is on screen (rendered
//       instantly on click) and never cached at module level — each popup
//       builds a fresh plan
//   F3  the overlay click does NOT dismiss the popup
import { describe, it, expect, vi, afterEach } from 'vitest'
import '@testing-library/jest-dom/vitest'
import React from 'react'
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react'
import Board from '../components/Board'
import { difficultyIntensity, difficultyRange, buildConfettiPlan } from '../confetti'
import { playCompletionSound } from '../completionSound'

vi.mock('../completionSound', () => ({
  playCompletionSound: vi.fn(() => false)
}))

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

// ---- fixtures (same board shape as v1.5.0-features.test.jsx) ---------------

const difficulties = [
  { id: 'd1', label: 'Easy', score: 1, color: '#4ade80', order: 0, active: true },
  { id: 'd2', label: 'Hard', score: 3, color: '#f87171', order: 1, active: true }
]
const categories = [
  { id: 'c-health', name: 'Health', color: '#4ade80', order: 0, active: true }
]
const markers = [{ id: 'm1', categoryId: 'c-health' }, { id: 'm2', categoryId: 'c-health' }]
const board = [
  { type: 'marker', markerId: 'm1' },
  { type: 'task', taskId: 't1' },
  { type: 'marker', markerId: 'm2' }
]
const tasks = [
  { id: 't1', text: 'Do a workout', createdAt: '2026-12-01T10:00:00.000Z', completion: null }
]

function makeData(overrides = {}) {
  return {
    schemaVersion: 1,
    meta: { createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z' },
    settings: { theme: 'dark', weekStartsOn: 1, fatigueIncrement: 0.1, fatigueCap: 3 },
    difficulties,
    categories,
    markers,
    board,
    tasks,
    workingOn: [],
    logs: [],
    activityLogs: [],
    ...overrides
  }
}

function renderBoardForCompletion(startData = makeData()) {
  const saved = []
  function Harness() {
    const [data, setData] = React.useState(startData)
    return (
      <Board
        data={data}
        onSave={(next) => { saved.push(next); setData(next) }}
      />
    )
  }
  render(<Harness />)
  return saved
}

function completeFirstTask(difficultyName = /Hard \(3\)/) {
  fireEvent.click(screen.getByRole('button', { name: 'Complete task: Do a workout' }))
  fireEvent.click(screen.getByRole('radio', { name: difficultyName }))
  fireEvent.click(screen.getByRole('button', { name: 'Complete', exact: true }))
}

// ---- P1 / S1: persistence + sound timing --------------------------------------

describe('popup persistence + sound timing (P1/S1)', () => {
  it('does NOT play the chime when the task is completed (popup mounts)', () => {
    renderBoardForCompletion()
    completeFirstTask()
    expect(screen.getByText('Health task completed !')).toBeTruthy()
    expect(playCompletionSound).not.toHaveBeenCalled()
  })

  it('still shows the popup after 6s+ of timers — no auto-dismiss', () => {
    vi.useFakeTimers()
    try {
      renderBoardForCompletion()
      completeFirstTask()
      act(() => { vi.advanceTimersByTime(8000) })
      expect(screen.getByText('Health task completed !')).toBeTruthy()
    } finally {
      vi.useRealTimers()
    }
  })

  it('clicking the overlay backdrop does NOT dismiss the popup', () => {
    renderBoardForCompletion()
    completeFirstTask()
    fireEvent.click(screen.getByRole('dialog'))
    expect(screen.getByText('Health task completed !')).toBeTruthy()
  })

  it('plays the chime exactly when "Nice!" is clicked', () => {
    vi.useFakeTimers()
    try {
      renderBoardForCompletion()
      completeFirstTask()
      fireEvent.click(screen.getByRole('button', { name: 'Nice!' }))
      expect(playCompletionSound).toHaveBeenCalledTimes(1)
      // the card vanishes instantly, the confetti storm takes the screen
      expect(screen.queryByText('Health task completed !')).toBeNull()
      expect(document.querySelectorAll('.confetti-piece').length).toBeGreaterThan(0)
    } finally {
      vi.useRealTimers()
    }
  })

  it('the confetti overlay self-cleans after the storm ends (no hoard)', () => {
    vi.useFakeTimers()
    try {
      renderBoardForCompletion()
      completeFirstTask()
      fireEvent.click(screen.getByRole('button', { name: 'Nice!' }))
      const before = document.querySelectorAll('.confetti-piece').length
      expect(before).toBeGreaterThan(0)
      act(() => { vi.advanceTimersByTime(9000) })
      expect(document.querySelectorAll('.confetti-piece').length).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })
})

// ---- F1/F2: the difficulty-scaled confetti -------------------------------------

describe('confetti scaling (F1/F2)', () => {
  it('normalizes the task difficulty inside the Difficulties range', () => {
    // Easy=1, Hard=3 → Hard sits at the top of the range
    expect(difficultyIntensity({ value: 3, min: 1, max: 3 })).toBe(1)
    expect(difficultyIntensity({ value: 1, min: 1, max: 3 })).toBe(0)
    expect(difficultyIntensity({ value: 2, min: 1, max: 3 })).toBe(0.5)
    // a difficulty beyond the range clamps into it
    expect(difficultyIntensity({ value: 9, min: 1, max: 3 })).toBe(1)
    expect(difficultyIntensity({ value: -4, min: 1, max: 3 })).toBe(0)
    // degenerate/missing ranges → the task IS the ceiling of what exists
    expect(difficultyIntensity({ value: 2, min: 2, max: 2 })).toBe(1)
    expect(difficultyIntensity({ value: 2 })).toBe(1) // no range given
    expect(difficultyIntensity({})).toBe(0) // no value → the least confetti
    expect(difficultyIntensity({ value: NaN, min: 1, max: 3 })).toBe(0)
  })

  it('difficultyRange reads the lowest/highest point values of Difficulties', () => {
    expect(difficultyRange(difficulties)).toEqual({ min: 1, max: 3 })
    expect(difficultyRange([{ id: 'x', score: 5 }])).toEqual({ min: 5, max: 5 })
    expect(difficultyRange([])).toEqual({ min: null, max: null })
    expect(difficultyRange(null)).toEqual({ min: null, max: null })
  })

  it('the hardest task gets far more confetti than the easiest one', () => {
    const hardest = buildConfettiPlan({ intensity: 1 })
    const easiest = buildConfettiPlan({ intensity: 0 })
    expect(hardest.totalCount).toBeGreaterThan(easiest.totalCount * 2)
    expect(hardest.totalCount).toBeGreaterThanOrEqual(150) // almost the whole screen
    expect(easiest.totalCount).toBeLessThanOrEqual(50) // the least confetti
    // harder tasks also storm LONGER (the screen stays filled longer)
    expect(hardest.durationMs).toBeGreaterThan(easiest.durationMs)
  })

  it('every piece rises bottom-to-top from the bottom edge', () => {
    const plan = buildConfettiPlan({ intensity: 0.5 })
    for (const p of plan.pieces) {
      expect(p.left).toBeGreaterThanOrEqual(0)
      expect(p.left).toBeLessThanOrEqual(100)
      expect(p.duration).toBeGreaterThan(0)
    }
  })

  it('builds a FRESH plan per call — nothing cached or hoarded at module level', () => {
    const a = buildConfettiPlan({ intensity: 0.5 })
    const b = buildConfettiPlan({ intensity: 0.5 })
    expect(a).not.toBe(b)
    expect(a.pieces).not.toBe(b.pieces)
  })
})

// ---- F1 in the UI: the rendered burst count follows the difficulty -------------

describe('rendered confetti follows the completed task difficulty (F1 UI)', () => {
  it('an Easy (lowest-value) task renders fewer pieces than a Hard one', () => {
    vi.useFakeTimers()
    try {
      // Easy completion
      renderBoardForCompletion()
      completeFirstTask(/Easy \(1\)/)
      fireEvent.click(screen.getByRole('button', { name: 'Nice!' }))
      const easyCount = document.querySelectorAll('.confetti-piece').length

      // Hard completion
      cleanup()
      vi.clearAllMocks()
      renderBoardForCompletion(makeData({ tasks: [{ ...tasks[0] }] }))
      completeFirstTask(/Hard \(3\)/)
      fireEvent.click(screen.getByRole('button', { name: 'Nice!' }))
      const hardCount = document.querySelectorAll('.confetti-piece').length

      expect(hardCount).toBeGreaterThan(easyCount)
    } finally {
      vi.useRealTimers()
    }
  })
})
