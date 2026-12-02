// activityLog.js — the Android helper for the SECOND log stream (v1.6.0
// mobile parity with desktop/src/activityLog.js).
//
// AGENT.md rule: every functional change lands on BOTH platforms. The
// desktop app has appended `activityLogs` entries since v1.5.0; until now
// the Android app only carried the field through core healing — its own
// mutations wrote NO activity entries, so the two writers disagreed about
// the same tracker.json. This helper closes that gap: the mobile actions
// (actions.js) now log exactly the same kinds with the same texts as the
// desktop Board/Settings/App do.
//
// Rules (identical to desktop):
//   - task completions are NOT logged here (they have their own `logs`
//     stream with full score breakdowns)
//   - plain view-navigation button clicks are NOT logged
//   - every OTHER tracked/mutating action IS logged
//
// The cap (70) and the append/cap logic live in @performance-tracker/core
// (pure, unit-tested, shared with desktop); this helper only builds the
// entry (timestamp + uuid) and returns the updated data object.

import { generateId, appendActivityLog } from '@performance-tracker/core'

/**
 * Return a NEW data object with one activity log entry appended.
 * NEVER mutates the input. `kind` must be one of the canonical kinds
 * (core ACTIVITY_KINDS); `text` is the human-facing subject of the action
 * (task text, category name, setting key...) or null.
 */
export function withActivityLog(data, { kind, text = null }, now) {
  const entry = {
    id: generateId(),
    timestamp: now,
    kind,
    text
  }
  return {
    ...data,
    activityLogs: appendActivityLog(data?.activityLogs, entry)
  }
}
