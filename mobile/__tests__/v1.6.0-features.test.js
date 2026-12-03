// v1.6.0-features.test.js — the user-requested behaviors from 2026-12-03
// (mobile parity with desktop v1.6.0, per the new AGENT.md rule):
//
//   P1  completing a task shows the celebration popup (title + day score +
//       contribution share) — and it NEVER auto-dismisses: the only exit is
//       its "Nice!" button
//   S1  the chime plays when "Nice!" is TAPPED, not when the task is
//       completed / the popup mounts
//   F1  the confetti storm is difficulty-scaled (task difficulty points
//       normalized inside the Difficulties [lowest, highest] range) and
//       pre-warmed while the popup shows — prepared, never cached/hoarded
//   A1  every mutating action now appends the SAME activityLogs entries
//       the desktop writes (kind + text) — completions stay in their own
//       `logs` stream only

import React from 'react'
import TestRenderer, { act } from 'react-test-renderer'
import { Modal } from 'react-native'
import { BoardScreen } from '../src/components/BoardScreen.js'
import { CompletionCelebration } from '../src/components/CompletionCelebration.js'
import { CompleteDialog } from '../src/components/dialogs.js'
import { FilledButton } from '../src/components/ui.js'
import {
  createTask,
  addTaskBelowMarker,
  updateTaskText,
  deleteTask,
  toggleWorkingOn,
  clearWorkingOn,
  addWorkingOn,
  completeTask,
  addMarker,
  deleteMarker,
  updateMarkerNote,
  createThreadTask,
  setDeadline,
  createCategory,
  addDifficulty,
  updateDifficulty,
  addCategory,
  updateCategory,
  clearLogs,
  clearActivityLogs,
  moveItem,
  updateSettings
} from '../src/actions.js'
import { difficultyIntensity, difficultyRange, buildConfettiPlan } from '../src/confetti.js'
import { getCurrentDate } from '@performance-tracker/core'
import { buildTheme } from '../src/theme.js'

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 24, bottom: 24, left: 0, right: 0 })
}))

// v1.7.0: the contribution bar's vibrant track is a LinearGradient — a
// pure JS stub keeps the celebration renderable under jest without the
// native component.
jest.mock('expo-linear-gradient', () => ({
  LinearGradient: function LinearGradient() {
    return null
  }
}))

// The chime module is fully mocked: the assertions are about WHEN it is
// called (the "Nice!" tap), never about audio hardware.
jest.mock('../src/completionSound.js', () => ({
  prepareCompletionSound: jest.fn(async () => false),
  playCompletionSound: jest.fn(() => false),
  releaseCompletionSound: jest.fn()
}))

import { playCompletionSound } from '../src/completionSound.js'

const theme = buildTheme('dark', 'dark')
const NOW = '2026-12-03T12:00:00.000Z'

// Board: Health category markers wrap t1 (strict category rule) → t1 is a
// "Health" task. difficulties 1..5 give a clean normalization range.
function makeData(overrides = {}) {
  return {
    schemaVersion: 1,
    meta: { createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z' },
    settings: { theme: 'system', fatigueIncrement: 0.1, fatigueCap: 3.0 },
    difficulties: [
      { id: 'd1', label: 'Easy', score: 1, color: '#4ade80', order: 0, active: true },
      { id: 'd2', label: 'Hard', score: 3, color: '#f87171', order: 1, active: true },
      { id: 'd3', label: 'Brutal', score: 5, color: '#dc2626', order: 2, active: true }
    ],
    categories: [
      { id: 'c1', name: 'Health', color: '#4ade80', order: 0, active: true, priorityMultiplier: 1 }
    ],
    markers: [
      { id: 'm1', categoryId: 'c1' },
      { id: 'm2', categoryId: 'c1' }
    ],
    board: [
      { type: 'marker', markerId: 'm1' },
      { type: 'task', taskId: 't1' },
      { type: 'marker', markerId: 'm2' }
    ],
    tasks: [
      { id: 't1', text: 'Do a workout', createdAt: '2026-12-01T08:00:00.000Z', updatedAt: '2026-12-01T08:00:00.000Z', completion: null }
    ],
    workingOn: [],
    logs: [],
    activityLogs: [],
    ...overrides
  }
}

function lastActivity(data) {
  const list = data.activityLogs || []
  return list[list.length - 1]
}

function makeStore() {
  const calls = []
  return {
    calls,
    mutate: async buildNext => {
      calls.push(buildNext)
    }
  }
}

async function mountBoard(data = makeData(), store = makeStore()) {
  let tree = null
  await act(async () => {
    tree = TestRenderer.create(
      <BoardScreen
        theme={theme}
        state={{ status: 'ready', data, conflicts: [] }}
        store={store}
        refreshing={false}
        onRefresh={() => {}}
        onShowConflictInfo={() => {}}
      />
    )
    await Promise.resolve()
  })
  return { tree, store }
}

async function tap(tree, label) {
  const matches = tree.root.findAll(
    n => n.props?.accessibilityLabel === label && typeof n.props.onPress === 'function'
  )
  if (matches.length === 0) throw new Error('no tappable element with label: ' + label)
  await act(async () => {
    matches[0].props.onPress()
  })
}

// every text string in the tree (host Text children) — accepts the renderer
// OR a single test instance (findByType result)
function textOf(tree) {
  const out = []
  const root = typeof tree.toJSON === 'function' ? tree.toJSON() : tree.root.toJSON()
  const visit = n => {
    if (Array.isArray(n)) {
      n.forEach(visit)
      return
    }
    if (n && typeof n === 'object') {
      if (n.type === 'Text' && Array.isArray(n.children)) {
        n.children.forEach(c => {
          if (typeof c === 'string') out.push(c)
        })
      }
      if (n.children) visit(n.children)
    }
  }
  visit(root)
  return out.join(' ')
}

// confetti pieces render as absolutely-positioned Animated.Views whose style
// array ends with the geometry object (position: 'absolute', top: 0)
function confettiCount(tree) {
  return tree.root.findAll(
    n =>
      Array.isArray(n.props?.style) &&
      n.props.style.length === 2 &&
      n.props.style[1] &&
      n.props.style[1].position === 'absolute' &&
      n.props.style[1].top === 0
  ).length
}

async function completeOnBoard(tree, difficultyRadio = 2) {
  await tap(tree, 'Complete task: Do a workout')
  const radios = tree.root.findAll(
    n => n.props?.accessibilityRole === 'radio' && typeof n.props?.onPress === 'function'
  )
  expect(radios.length).toBeGreaterThan(0)
  await act(async () => {
    radios[difficultyRadio].props.onPress()
  })
  const completeBtn = tree.root
    .findAllByType(FilledButton)
    .find(b => b.props.label === 'Complete')
  await act(async () => {
    completeBtn.props.onPress()
  })
}

afterEach(() => {
  jest.clearAllMocks()
})

// ---------------------------------------------------------------------------
// A1 — activity log parity on every mutating action
// ---------------------------------------------------------------------------

describe('activity log parity (A1)', () => {
  test('createTask logs task-added with the task text', () => {
    const next = createTask(makeData(), 'Read a paper', NOW)
    expect(lastActivity(next).kind).toBe('task-added')
    expect(lastActivity(next).text).toBe('Read a paper')
    expect(next.activityLogs).toHaveLength(1)
  })

  test('addTaskBelowMarker logs task-added with the final text', () => {
    const next = addTaskBelowMarker(makeData(), 'm1', 'Stretch', NOW)
    expect(lastActivity(next).kind).toBe('task-added')
    expect(lastActivity(next).text).toBe('Stretch')
  })

  test('updateTaskText logs task-edited with the new text', () => {
    const next = updateTaskText(makeData(), 't1', 'Do a big workout', NOW)
    expect(lastActivity(next).kind).toBe('task-edited')
    expect(lastActivity(next).text).toBe('Do a big workout')
  })

  test('deleteTask logs task-deleted with the deleted text', () => {
    const next = deleteTask(makeData(), 't1', NOW)
    expect(lastActivity(next).kind).toBe('task-deleted')
    expect(lastActivity(next).text).toBe('Do a workout')
  })

  test('toggleWorkingOn logs added/removed with the task text', () => {
    const added = toggleWorkingOn(makeData(), 't1', NOW)
    expect(lastActivity(added).kind).toBe('working-on-added')
    expect(lastActivity(added).text).toBe('Do a workout')
    const removed = toggleWorkingOn({ ...makeData(), workingOn: ['t1'] }, 't1', NOW)
    expect(lastActivity(removed).kind).toBe('working-on-removed')
  })

  test('clearWorkingOn logs working-on-cleared', () => {
    const next = clearWorkingOn({ ...makeData(), workingOn: ['t1'] }, NOW)
    expect(lastActivity(next).kind).toBe('working-on-cleared')
    expect(lastActivity(next).text).toBeNull()
  })

  test('addWorkingOn (the Randomizer) logs randomizer-pick with the text', () => {
    const next = addWorkingOn(makeData(), 't1', NOW)
    expect(lastActivity(next).kind).toBe('randomizer-pick')
    expect(lastActivity(next).text).toBe('Do a workout')
  })

  test('addMarker / deleteMarker log with the category name', () => {
    const added = addMarker(makeData(), 'c1', NOW)
    expect(lastActivity(added).kind).toBe('marker-added')
    expect(lastActivity(added).text).toBe('Health')
    const removed = deleteMarker({ ...makeData(), board: [{ type: 'marker', markerId: 'm1' }] }, 'm1', NOW)
    expect(lastActivity(removed).kind).toBe('marker-deleted')
    expect(lastActivity(removed).text).toBe('Health')
  })

  test('updateMarkerNote logs marker-note-updated with the category name', () => {
    const next = updateMarkerNote({ ...makeData(), markers: [{ id: 'm1', categoryId: 'c1' }] }, 'm1', 'note', NOW)
    expect(lastActivity(next).kind).toBe('marker-note-updated')
    expect(lastActivity(next).text).toBe('Health')
  })

  test('createThreadTask logs thread-created with the new task text', () => {
    const next = createThreadTask(makeData(), 't1', NOW)
    expect(lastActivity(next).kind).toBe('thread-created')
    expect(lastActivity(next).text).toMatch(/Do a workout #\d/)
  })

  test('setDeadline logs deadline-set / deadline-cleared with the task text', () => {
    const set = setDeadline(makeData(), 't1', '2026-12-04', NOW)
    expect(lastActivity(set).kind).toBe('deadline-set')
    expect(lastActivity(set).text).toBe('Do a workout')
    const cleared = setDeadline(makeData(), 't1', '', NOW)
    expect(lastActivity(cleared).kind).toBe('deadline-cleared')
  })

  test('category / difficulty mutations log the desktop kinds', () => {
    const cat = createCategory(makeData(), { name: 'Study', color: '#f59e0b' }, NOW)
    expect(lastActivity(cat).kind).toBe('category-created')
    expect(lastActivity(cat).text).toBe('Study')

    const diff = addDifficulty(makeData(), NOW)
    expect(lastActivity(diff).kind).toBe('difficulty-added')
    expect(lastActivity(diff).text).toBe('New Difficulty')

    const diffUpd = updateDifficulty(makeData(), 'd2', { score: 4 }, NOW)
    expect(lastActivity(diffUpd).kind).toBe('difficulty-updated')
    expect(lastActivity(diffUpd).text).toBe('Hard')

    const catAdd = addCategory(makeData(), NOW)
    expect(lastActivity(catAdd).kind).toBe('category-created')

    const catUpd = updateCategory(makeData(), 'c1', { name: 'Fitness' }, NOW)
    expect(lastActivity(catUpd).kind).toBe('category-updated')
    expect(lastActivity(catUpd).text).toBe('Fitness')
  })

  test('board reorder logs board-reordered', () => {
    const next = moveItem(makeData(), 'm1', 'down', NOW)
    expect(lastActivity(next).kind).toBe('board-reordered')
  })

  test('updateSettings logs settings-changed per changed key', () => {
    const next = updateSettings(makeData(), { theme: 'dark', weekStartsOn: 0 }, NOW)
    const kinds = next.activityLogs.map(e => e.kind)
    expect(kinds).toEqual(['settings-changed', 'settings-changed'])
    expect(next.activityLogs.map(e => e.text)).toEqual(['theme', 'weekStartsOn'])
  })

  test('clearLogs logs logs-cleared; clearActivityLogs keeps ONE entry', () => {
    const cleared = clearLogs(makeData(), NOW)
    expect(cleared.logs).toEqual([])
    expect(lastActivity(cleared).kind).toBe('logs-cleared')

    const withHistory = { ...makeData(), activityLogs: [{ id: 'a', kind: 'task-added', text: 'x', timestamp: NOW }] }
    const clearedActivity = clearActivityLogs(withHistory, NOW)
    expect(clearedActivity.activityLogs).toHaveLength(1)
    expect(clearedActivity.activityLogs[0].kind).toBe('activity-logs-cleared')
  })

  test('completing a task does NOT append an activity entry (own stream)', () => {
    const next = completeTask(makeData(), { taskId: 't1', difficultyId: 'd2', date: getCurrentDate(), note: '' }, NOW)
    expect(next.activityLogs).toHaveLength(0)
    expect(next.logs).toHaveLength(1)
    expect(next.logs[0].taskId).toBe('t1')
  })

  test('activity entries carry id + timestamp + kind + text shape (desktop parity)', () => {
    const next = createTask(makeData(), 'Read a paper', NOW)
    const e = lastActivity(next)
    expect(typeof e.id).toBe('string')
    expect(e.timestamp).toBe(NOW)
    expect(typeof e.kind).toBe('string')
  })

  test('no action mutates the input data', () => {
    const data = { ...makeData(), activityLogs: [] }
    createTask(data, 'x', NOW)
    toggleWorkingOn(data, 't1', NOW)
    updateSettings(data, { theme: 'dark' }, NOW)
    expect(data.activityLogs).toHaveLength(0)
    expect(data.tasks).toHaveLength(1)
  })
})

// ---------------------------------------------------------------------------
// F1 — the difficulty-scaled confetti module
// ---------------------------------------------------------------------------

describe('confetti scaling (F1)', () => {
  test('normalizes the task difficulty inside the Difficulties range', () => {
    expect(difficultyIntensity({ value: 5, min: 1, max: 5 })).toBe(1)
    expect(difficultyIntensity({ value: 1, min: 1, max: 5 })).toBe(0)
    expect(difficultyIntensity({ value: 3, min: 1, max: 5 })).toBe(0.5)
    expect(difficultyIntensity({ value: 9, min: 1, max: 5 })).toBe(1)
    expect(difficultyIntensity({ value: 2, min: 2, max: 2 })).toBe(1)
    expect(difficultyIntensity({ value: 2 })).toBe(1)
    expect(difficultyIntensity({})).toBe(0)
  })

  test('difficultyRange reads the lowest/highest point values', () => {
    expect(difficultyRange(makeData().difficulties)).toEqual({ min: 1, max: 5 })
    expect(difficultyRange([{ id: 'x', score: 5 }])).toEqual({ min: 5, max: 5 })
    expect(difficultyRange([])).toEqual({ min: null, max: null })
  })

  test('the hardest task gets far more confetti than the easiest one', () => {
    const hardest = buildConfettiPlan({ intensity: 1 })
    const easiest = buildConfettiPlan({ intensity: 0 })
    expect(hardest.totalCount).toBeGreaterThan(easiest.totalCount * 2)
    expect(hardest.totalCount).toBeGreaterThanOrEqual(80) // nearly the whole screen
    expect(easiest.totalCount).toBeLessThanOrEqual(25) // the least confetti
    expect(hardest.durationMs).toBeGreaterThan(easiest.durationMs)
  })

  test('every piece stays inside a valid emission window (0..1)', () => {
    const plan = buildConfettiPlan({ intensity: 0.5 })
    for (const p of plan.pieces) {
      expect(p.delayFrac).toBeGreaterThanOrEqual(0)
      expect(p.delayFrac + p.spanFrac).toBeLessThanOrEqual(1)
      expect(p.spanFrac).toBeGreaterThan(0.1)
      expect(p.leftPct).toBeGreaterThanOrEqual(0)
      expect(p.leftPct).toBeLessThanOrEqual(100)
    }
  })

  test('builds a FRESH plan per call — nothing cached at module level', () => {
    const a = buildConfettiPlan({ intensity: 0.5 })
    const b = buildConfettiPlan({ intensity: 0.5 })
    expect(a).not.toBe(b)
    expect(a.pieces).not.toBe(b.pieces)
  })
})

// ---------------------------------------------------------------------------
// P1 / S1 — the celebration popup lifecycle
// ---------------------------------------------------------------------------

describe('celebration popup (P1/S1)', () => {
  const payload = {
    categoryName: 'Health',
    finalScore: 15,
    dayBefore: 45,
    dayAfter: 60,
    difficultyValue: 5,
    difficultyMin: 1,
    difficultyMax: 5
  }

  async function mountCelebration(celebration = payload) {
    let tree = null
    await act(async () => {
      tree = TestRenderer.create(
        <CompletionCelebration theme={theme} celebration={celebration} onDone={() => {}} />
      )
    })
    return tree
  }

  test('shows the title, day score and contribution share', async () => {
    const tree = await mountCelebration()
    const text = textOf(tree)
    expect(text).toContain('Health task completed !')
    expect(text).toContain('60 pts')
    expect(text).toMatch(/\+\s*15 pts/)
    expect(text).toContain("25 % of today's score")
    expect(text).toContain('(was 45 pts)')
    act(() => tree.unmount())
  })

  test('does NOT play the chime on mount and never auto-dismisses', async () => {
    const tree = await mountCelebration()
    expect(playCompletionSound).not.toHaveBeenCalled()
    // real-time wait: nothing schedules a dismissal timer at all
    await act(async () => {
      await new Promise(r => setTimeout(r, 80))
    })
    expect(tree.root.findByType(CompletionCelebration)).toBeTruthy()
    // Android hardware back (Modal onRequestClose) is a deliberate no-op
    const modal = tree.root.findByType(Modal)
    expect(typeof modal.props.onRequestClose).toBe('function')
    act(() => {
      modal.props.onRequestClose()
    })
    expect(tree.root.findByType(CompletionCelebration)).toBeTruthy()
    act(() => tree.unmount())
  })

  test('the ONLY exit is the Nice! button: chime + confetti burst', async () => {
    const tree = await mountCelebration()
    expect(confettiCount(tree)).toBe(0) // prepared, not yet rendered
    const niceBtn = tree.root
      .findAllByType(FilledButton)
      .find(b => b.props.label === 'Nice!')
    await act(async () => {
      niceBtn.props.onPress()
    })
    expect(playCompletionSound).toHaveBeenCalledTimes(1)
    // max difficulty (5 of 1..5) → the storm fills nearly the whole screen
    expect(confettiCount(tree)).toBeGreaterThanOrEqual(80)
    act(() => tree.unmount())
  })

  test('the easiest task gets the least confetti', async () => {
    const tree = await mountCelebration({ ...payload, difficultyValue: 1 })
    const niceBtn = tree.root
      .findAllByType(FilledButton)
      .find(b => b.props.label === 'Nice!')
    await act(async () => {
      niceBtn.props.onPress()
    })
    expect(confettiCount(tree)).toBeLessThanOrEqual(25)
    act(() => tree.unmount())
  })
})

// ---------------------------------------------------------------------------
// The full board flow — popup appears AFTER completion, sound only on tap
// ---------------------------------------------------------------------------

describe('board completion flow (P1/S1 integration)', () => {
  test('completing a task pops the celebration; chime waits for Nice!', async () => {
    const { tree } = await mountBoard(makeData())
    await completeOnBoard(tree) // Brutal (5) difficulty

    // the popup is up with the Health category title (t1 between Health markers)
    const celebration = tree.root.findByType(CompletionCelebration)
    const all = textOf(tree)
    expect(all).toContain('Health task completed !')
    expect(all).toMatch(/\+\s*5 pts/)

    // completion itself never played the chime
    expect(playCompletionSound).not.toHaveBeenCalled()

    // the ONLY exit fires the chime + the confetti storm
    const niceBtn = celebration
      .findAllByType(FilledButton)
      .find(b => b.props.label === 'Nice!')
    await act(async () => {
      niceBtn.props.onPress()
    })
    expect(playCompletionSound).toHaveBeenCalledTimes(1)
    expect(confettiCount(tree)).toBeGreaterThan(0)

    act(() => tree.unmount())
  })

  test('a harder completion renders more confetti than an easy one', async () => {
    const { tree: easyTree } = await mountBoard(makeData())
    await completeOnBoard(easyTree, 0) // Easy (1)
    const easyNice = easyTree.root
      .findByType(CompletionCelebration)
      .findAllByType(FilledButton)
      .find(b => b.props.label === 'Nice!')
    await act(async () => {
      easyNice.props.onPress()
    })
    const easyCount = confettiCount(easyTree)
    expect(easyCount).toBeGreaterThan(0)
    act(() => easyTree.unmount())

    const { tree: hardTree } = await mountBoard(makeData())
    await completeOnBoard(hardTree, 2) // Brutal (5)
    const hardNice = hardTree.root
      .findByType(CompletionCelebration)
      .findAllByType(FilledButton)
      .find(b => b.props.label === 'Nice!')
    await act(async () => {
      hardNice.props.onPress()
    })
    const hardCount = confettiCount(hardTree)
    expect(hardCount).toBeGreaterThan(easyCount)
    act(() => hardTree.unmount())
  })
})
