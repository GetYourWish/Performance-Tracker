// v1.5.0 feature tests — the user-requested behaviors from 2026-12-02:
//
//   BACKUPS (main-process rules live in backup-utils.cjs):
//     B1  backup folder is "Tracker Backups" (kept next to tracker.json)
//
//   LOGS:
//     L1  adding a task appends a 'task-added' activity log entry
//     L2  activity log window is 70 entries (core) and appends never mutate
//     L3  completion log window is now 20 entries (was 500)
//     L4  completing a task does NOT create an activity log (own stream)
//
//   COMPLETION CELEBRATION:
//     C1  completing a task shows "(Category) task completed !" with the
//         day score, the task's points and the contribution bar share
//     C2  the popup dismisses via its button (v1.6.0: "Nice!")
//     C3  the chime is safe in environments without Web Audio
import { describe, it, expect, vi, afterEach } from 'vitest'
import '@testing-library/jest-dom/vitest'
import React from 'react'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import Board from '../components/Board'
import Settings from '../components/Settings'
import {
  getCurrentDate,
  ACTIVITY_LOG_KEEP,
  COMPLETION_LOG_KEEP,
  appendActivityLog
} from '@performance-tracker/core'
import { withActivityLog } from '../activityLog'
import { playCompletionSound } from '../completionSound'
// eslint-disable-next-line no-restricted-imports -- pure rules module; the rule targets shipped renderer code importing Node/electron builtins
import { BACKUP_DIR_NAME, BACKUP_KEEP } from '../../electron/backup-utils.cjs'

afterEach(cleanup)

// ---- fixtures -------------------------------------------------------------

const difficulties = [
  { id: 'd1', label: 'Easy', score: 1, color: '#4ade80', order: 0, active: true },
  { id: 'd2', label: 'Hard', score: 3, color: '#f87171', order: 1, active: true }
]
const categories = [
  { id: 'c-health', name: 'Health', color: '#4ade80', order: 0, active: true }
]
const markers = [
  { id: 'm1', categoryId: 'c-health' },
  { id: 'm2', categoryId: 'c-health' }
]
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

// ---- B1: backup folder ------------------------------------------------------

describe('backup folder rules (B1)', () => {
  it('backups live in a folder named "Tracker Backups" (user request)', () => {
    expect(BACKUP_DIR_NAME).toBe('Tracker Backups')
  })

  it('the rotation window still keeps the newest 30', () => {
    expect(BACKUP_KEEP).toBe(30)
  })
})

// ---- L1/L4: activity log appends ---------------------------------------------

describe('activity log on board actions (L1)', () => {
  it('adding a task appends a task-added entry (with the task text)', () => {
    const saved = []
    function Harness() {
      const [data, setData] = React.useState(makeData())
      return (
        <Board
          data={data}
          onSave={(next) => { saved.push(next); setData(next) }}
        />
      )
    }
    render(<Harness />)

    const input = screen.getByPlaceholderText('Type a task and press Enter...')
    fireEvent.change(input, { target: { value: 'Read 20 pages' } })
    fireEvent.keyDown(input, { key: 'Enter' })

    const last = saved[saved.length - 1]
    expect(last.activityLogs).toHaveLength(1)
    expect(last.activityLogs[0].kind).toBe('task-added')
    expect(last.activityLogs[0].text).toBe('Read 20 pages')
    expect(last.activityLogs[0].timestamp).toBeTruthy()
    expect(last.activityLogs[0].id).toBeTruthy()
  })

  it('deleting a task appends a task-deleted entry', () => {
    const saved = []
    function Harness() {
      const [data, setData] = React.useState(makeData())
      return (
        <Board
          data={data}
          onSave={(next) => { saved.push(next); setData(next) }}
        />
      )
    }
    render(<Harness />)

    fireEvent.click(screen.getByRole('button', { name: 'Delete task: Do a workout' })) // row delete button
    fireEvent.click(screen.getByRole('button', { name: 'Delete' })) // confirm dialog

    const last = saved[saved.length - 1]
    const entry = last.activityLogs.find(e => e.kind === 'task-deleted')
    expect(entry).toBeTruthy()
    expect(entry.text).toBe('Do a workout')
  })
})

// ---- L2: the 70-entry window --------------------------------------------------

describe('activity log window (L2)', () => {
  it('ACTIVITY_LOG_KEEP is 70 (user request: "max of 70 tracked logs")', () => {
    expect(ACTIVITY_LOG_KEEP).toBe(70)
  })

  it('appendActivityLog caps at 70 and drops the OLDEST', () => {
    const entries = Array.from({ length: 70 }, (_, i) => ({ id: `a${i}` }))
    const out = appendActivityLog(entries, { id: 'NEW' })
    expect(out).toHaveLength(70)
    expect(out[0].id).toBe('a1')
    expect(out[69].id).toBe('NEW')
  })

  it('withActivityLog never mutates the input data', () => {
    const data = makeData()
    const snapshot = JSON.stringify(data)
    withActivityLog(data, { kind: 'task-added', text: 'x' })
    expect(JSON.stringify(data)).toBe(snapshot)
  })
})

// ---- L3: completion log window is 20 -------------------------------------------

describe('completion log window (L3)', () => {
  it('COMPLETION_LOG_KEEP is 20 (user request: "cap it to 20 entries")', () => {
    expect(COMPLETION_LOG_KEEP).toBe(20)
  })

  it('healing caps an oversized completion log at 20', async () => {
    const { validateAndHealData } = await import('@performance-tracker/core')
    const file = makeData()
    file.logs = Array.from({ length: 50 }, (_, i) => ({ id: `l${i}` }))
    const healed = validateAndHealData(file)
    expect(healed.logs).toHaveLength(20)
    expect(healed.logs[0].id).toBe('l30') // newest 20 kept
  })
})

// ---- L4 + C1/C2: completion flow (activity log NOT used; celebration IS) ------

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

function completeFirstTask() {
  // open the completion popup from the row's Complete button
  fireEvent.click(screen.getByRole('button', { name: 'Complete task: Do a workout' }))
  // pick the first difficulty chip and confirm
  fireEvent.click(screen.getByRole('radio', { name: /Hard \(3\)/ }))
  fireEvent.click(screen.getByRole('button', { name: 'Complete', exact: true }))
}

describe('completion celebration (C1/C2/L4)', () => {
  it('shows "(Category) task completed !" with day score + contribution share', () => {
    // 3 previously completed tasks on today (Easy=1pt each, fatigue 1/1.1/1.2)
    const today = getCurrentDate()
    const base = 1 // Easy difficulty score
    const done = [0, 1, 2].map(i => ({
      id: `p${i}`,
      text: `Done ${i}`,
      createdAt: '2026-12-01T08:00:00.000Z',
      completion: {
        completedDate: today,
        completedAt: new Date(Date.now() - (3 - i) * 3600_000).toISOString(),
        difficultyId: 'd1',
        categoryId: 'c-health',
        note: ''
      }
    }))
    const startData = makeData({ tasks: [...tasks, ...done] })
    const saved = renderBoardForCompletion(startData)

    completeFirstTask()

    // C1: the title follows "(task category) task completed !"
    expect(screen.getByText('Health task completed !')).toBeTruthy()

    // C1: the +points chip for this task (Hard 3 × fatigue 1.3 = 3.9)
    expect(screen.getByText('+3.9 pts')).toBeTruthy()

    // C1: the contribution share — 3.9 of the day total (3.3 + 3.9 = 7.2)
    expect(screen.getByText("54% of today's score")).toBeTruthy()

    // L4: completions write to `logs` (length 1) and NOT to activityLogs
    const last = saved[saved.length - 1]
    expect(last.logs).toHaveLength(1)
    expect(last.logs[0].taskText).toBe('Do a workout')
    expect(last.activityLogs).toHaveLength(0)
    // the day total rendered: 7.2 pts
    expect(screen.getAllByText(/7\.2 pts/).length).toBeGreaterThan(0)
    // the saved task itself
    expect(last.tasks.find(t => t.id === 't1').completion).toBeTruthy()
  })

  it('an uncategorized task falls back to "Task completed !"', () => {
    const startData = makeData({
      markers: [],
      board: [{ type: 'task', taskId: 't1' }]
    })
    renderBoardForCompletion(startData)
    completeFirstTask()
    expect(screen.getByText('Task completed !')).toBeTruthy()
  })

  it('dismisses via the Nice! button (the card vanishes the moment it is clicked)', () => {
    renderBoardForCompletion()
    completeFirstTask()
    fireEvent.click(screen.getByRole('button', { name: 'Nice!' }))
    expect(screen.queryByText('Health task completed !')).toBeNull()
  })
})

// ---- C3: the chime is safe without Web Audio ------------------------------------

describe('completion sound (C3)', () => {
  it('returns false (and does not throw) when AudioContext is unavailable', () => {
    // jsdom has no AudioContext — exactly the guard case
    expect(typeof window.AudioContext).toBe('undefined')
    expect(playCompletionSound()).toBe(false)
  })
})

// ---- Settings ▸ Logs: the activity log section ---------------------------------

describe('Settings Logs tab — activity log section', () => {
  it('renders Activity Log with entries and the 70-entry counter', () => {
    const data = makeData({
      activityLogs: [
        { id: 'act1', timestamp: new Date().toISOString(), kind: 'task-added', text: 'Read 20 pages' },
        { id: 'act2', timestamp: new Date().toISOString(), kind: 'randomizer-pick', text: 'Do a workout' }
      ]
    })
    render(<Settings data={data} onSave={vi.fn()} dataFile="C:/data/tracker.json" />)
    fireEvent.click(screen.getByRole('button', { name: 'Logs' }))

    expect(screen.getByText('Activity Log')).toBeTruthy()
    expect(screen.getByText('2 / 70')).toBeTruthy()
    // newest first — kind chips resolved through the core vocabulary
    expect(screen.getByText('Task added')).toBeTruthy()
    expect(screen.getByText('Randomizer pick')).toBeTruthy()
    expect(screen.getByText('Read 20 pages')).toBeTruthy()
    expect(screen.getByText('Do a workout')).toBeTruthy()
  })

  it('shows the completion log note capped at 20', () => {
    render(<Settings data={makeData()} onSave={vi.fn()} dataFile="C:/data/tracker.json" />)
    fireEvent.click(screen.getByRole('button', { name: 'Logs' }))
    expect(screen.getByText(/capped at 20 entries/i)).toBeTruthy()
  })
})
