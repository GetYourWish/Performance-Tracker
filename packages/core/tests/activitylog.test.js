// activitylog.test.js — the second log stream (v1.3.0 core).
//
// User request (2026-12-02): "i would like to see other things like the
// tasks added ... also any other actions done except the completed tasks
// since we already have a logging for it and clicking on buttons around the
// app but the rest should go there, have a max of 70 tracked logs of this
// kind."
//
// Pins: the 70-entry window, the pure append semantics (never mutates,
// garbage input tolerated), the heal-time cap, and the kind vocabulary.
import { describe, it, expect } from 'vitest'
import {
  ACTIVITY_LOG_KEEP,
  ACTIVITY_KINDS,
  appendActivityLog,
  capActivityLog
} from '../index.js'

describe('activitylog window', () => {
  it('keeps 70 entries (user request 2026-12-02)', () => {
    expect(ACTIVITY_LOG_KEEP).toBe(70)
  })

  it('appends without capping under the window', () => {
    const out = appendActivityLog([{ id: 'a1' }], { id: 'a2', kind: 'task-added', text: 'x' })
    expect(out).toHaveLength(2)
    expect(out[1].id).toBe('a2')
  })

  it('never mutates the input array', () => {
    const input = [{ id: 'a1' }]
    const snapshot = JSON.stringify(input)
    appendActivityLog(input, { id: 'a2' })
    appendActivityLog(input, { id: 'a3' })
    expect(JSON.stringify(input)).toBe(snapshot)
  })

  it('appending at exactly the window drops the OLDEST and keeps the newest', () => {
    // 70 entries exist; appending the 71st must evict a0 and keep NEW last
    const entries = Array.from({ length: 70 }, (_, i) => ({ id: `a${i}` }))
    const out = appendActivityLog(entries, { id: 'NEW' })
    expect(out).toHaveLength(70)
    expect(out[0].id).toBe('a1')
    expect(out[69].id).toBe('NEW')
  })

  it('never evicts the newest entries, only the oldest', () => {
    const entries = Array.from({ length: 70 }, (_, i) => ({ id: `a${i}` }))
    const out = appendActivityLog(appendActivityLog(entries, { id: 'N1' }), { id: 'N2' })
    expect(out).toHaveLength(70)
    expect(out[0].id).toBe('a2')
    expect(out[68].id).toBe('N1')
    expect(out[69].id).toBe('N2')
  })

  it('tolerates null/undefined entries input', () => {
    expect(appendActivityLog(null, { id: 'a1' })).toEqual([{ id: 'a1' }])
    expect(appendActivityLog(undefined, { id: 'a1' })).toEqual([{ id: 'a1' }])
  })

  it('custom keep window works (rotation guard for other callers)', () => {
    const entries = Array.from({ length: 3 }, (_, i) => ({ id: `a${i}` }))
    const out = appendActivityLog(entries, { id: 'NEW' }, 3)
    expect(out).toHaveLength(3)
    expect(out[0].id).toBe('a1')
    expect(out[2].id).toBe('NEW')
  })
})

describe('activitylog heal-time cap', () => {
  it('returns [] for non-arrays', () => {
    expect(capActivityLog(null)).toEqual([])
    expect(capActivityLog(undefined)).toEqual([])
    expect(capActivityLog('nope')).toEqual([])
  })

  it('keeps the newest 70 (same window as append)', () => {
    const entries = Array.from({ length: 90 }, (_, i) => ({ id: `a${i}` }))
    const out = capActivityLog(entries)
    expect(out).toHaveLength(70)
    expect(out[0].id).toBe('a20')
    expect(out[69].id).toBe('a89')
  })

  it('does not copy when under the window', () => {
    const entries = [{ id: 'a1' }, { id: 'a2' }]
    expect(capActivityLog(entries)).toBe(entries)
  })
})

describe('activitylog kind vocabulary', () => {
  it('has every kind the desktop app appends', () => {
    const expected = [
      'task-added', 'task-deleted', 'task-edited', 'thread-created',
      'deadline-set', 'deadline-cleared', 'marker-added', 'marker-deleted',
      'marker-note-updated', 'category-created', 'category-updated',
      'difficulty-added', 'difficulty-updated', 'settings-changed',
      'working-on-added', 'working-on-removed', 'working-on-cleared',
      'randomizer-pick', 'board-reordered', 'recurring-auto-added',
      'deadline-auto-added', 'backup-created', 'data-folder-moved',
      'logs-cleared', 'activity-logs-cleared'
    ]
    for (const kind of expected) {
      expect(ACTIVITY_KINDS[kind]).toBeTruthy()
    }
    expect(Object.keys(ACTIVITY_KINDS)).toHaveLength(expected.length)
  })

  it('never uses the completion kind (that stream lives in `logs`)', () => {
    expect(ACTIVITY_KINDS['task-completed']).toBeUndefined()
  })
})
