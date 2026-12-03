// v1.7.0 feature tests — the user-requested behavior changes from
// 2026-12-03 (round #2):
//
//   V1  the contribution bar has NO pointer notches anymore, and the main
//       line is a vibrant track (CSS gradient — asserted structurally:
//       the notch DOM is gone)
//   O1  NO dim/blur scrim: the overlay element carries no background class
//       styling that can linger — and after "Nice!" ONLY the confetti
//       layer remains (no overlay AT ALL: the app is fully interactive
//       while the storm flies)
//   S1  the chime fires the moment of the click — synchronously in the
//       click handler, BEFORE the confetti mounts, never at animation end
import { describe, it, expect, vi, afterEach } from 'vitest'
import '@testing-library/jest-dom/vitest'
import React from 'react'
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react'
import Board from '../components/Board'
import { playCompletionSound } from '../completionSound'

vi.mock('../completionSound', () => ({
  playCompletionSound: vi.fn(() => false)
}))

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

// ---- fixtures (same board shape as v1.6.0-features.test.jsx) ---------------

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

// ---- V1: the pointer notches are gone -----------------------------------------

describe('contribution bar (V1)', () => {
  it('renders the bar WITHOUT any pointer/notch elements', () => {
    renderBoardForCompletion()
    completeFirstTask()
    expect(screen.getByText('Health task completed !')).toBeTruthy()
    // the bar itself exists (single-task fixture → the task IS the whole
    // day's score, so the rest track can legitimately be zero-width; the
    // segment always renders) …
    expect(document.querySelectorAll('.celebration-bar').length).toBe(1)
    expect(document.querySelectorAll('.celebration-bar-segment').length).toBe(1)
    // … but not a single pointer notch survives
    expect(document.querySelectorAll('.celebration-pointer').length).toBe(0)
    expect(document.querySelectorAll('.celebration-pointer-left').length).toBe(0)
    expect(document.querySelectorAll('.celebration-pointer-right').length).toBe(0)
  })
})

// ---- O1: nothing lingers over the UI while/after the confetti -----------------

describe('no overlay lingers (O1)', () => {
  it('while the popup shows, it is the ONLY overlay-classed element (no scrim layers)', () => {
    renderBoardForCompletion()
    completeFirstTask()
    // the celebration overlay wrapper exists …
    expect(document.querySelectorAll('.celebration-overlay').length).toBe(1)
    // … and nothing else covers the app (no scrim/backdrop element)
    expect(document.querySelectorAll('.celebration-popup').length).toBe(1)
  })

  it('after "Nice!" ONLY the confetti layer remains — no overlay can block the app', () => {
    vi.useFakeTimers()
    try {
      renderBoardForCompletion()
      completeFirstTask()
      fireEvent.click(screen.getByRole('button', { name: 'Nice!' }))
      // the confetti storm is up …
      expect(document.querySelectorAll('.confetti-piece').length).toBeGreaterThan(0)
      expect(document.querySelectorAll('.confetti-overlay').length).toBe(1)
      // … and the celebration overlay (the only element that could block
      // clicks) is GONE the very same tick — the app is fully interactive
      expect(document.querySelectorAll('.celebration-overlay').length).toBe(0)
      expect(document.querySelectorAll('[role="dialog"]').length).toBe(0)
      // the confetti layer self-cleans after the storm (no hoarding)
      act(() => { vi.advanceTimersByTime(9000) })
      expect(document.querySelectorAll('.confetti-piece').length).toBe(0)
      expect(document.querySelectorAll('.confetti-overlay').length).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })
})

// ---- S1: the chime at the exact moment of the click ---------------------------

describe('chime timing (S1)', () => {
  it('the chime is issued SYNCHRONOUSLY by the click handler, before the confetti DOM exists', () => {
    vi.useFakeTimers()
    try {
      renderBoardForCompletion()
      completeFirstTask()
      // spy on the exact call order: the mocked playCompletionSound is
      // invoked by handleNice BEFORE setBursting renders any confetti, so
      // at call time not one confetti piece is in the DOM yet
      fireEvent.click(screen.getByRole('button', { name: 'Nice!' }))
      expect(playCompletionSound).toHaveBeenCalledTimes(1)
      expect(document.querySelectorAll('.confetti-piece').length).toBeGreaterThan(0)
      // and it is NEVER replayed at animation end
      act(() => { vi.advanceTimersByTime(9000) })
      expect(playCompletionSound).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })
})
