// activityLog.js — desktop helper for the SECOND log stream (v1.5.0).
//
// User request (2026-12-02): "i would like to see other things like the
// tasks added ... also any other actions done except the completed tasks
// since we already have a logging for it and clicking on buttons around
// the app but the rest should go there, have a max of 70 tracked logs of
// this kind."
//
// Rules:
//   - task completions are NOT logged here (they already have their own
//     `logs` stream with full score breakdowns)
//   - plain view-navigation button clicks are NOT logged (user excluded
//     them explicitly)
//   - every OTHER tracked/mutating action IS logged: task added / deleted /
//     edited, markers, categories, difficulties, settings, working-on,
//     deadlines, threads, randomizer picks, backups, data folder moves,
//     log clears, ...
//
// The cap (70) and the append/cap logic live in @performance-tracker/core
// (pure, unit-tested, shared with mobile); this helper only builds the
// entry (timestamp + uuid) and returns the updated data object.

import {
  generateId,
  appendActivityLog
} from '@performance-tracker/core'

/**
 * Return a NEW data object with one activity log entry appended.
 * NEVER mutates the input. `kind` must be one of the canonical kinds
 * (core ACTIVITY_KINDS); `text` is the human-facing subject of the action
 * (task text, category name, setting key...) or null.
 */
export function withActivityLog(data, { kind, text = null }, now = new Date().toISOString()) {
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
