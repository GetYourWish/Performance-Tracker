// activitylog.js — the SECOND log stream: activity (audit) log entries.
//
// User request (2026-12-02): "i would like to see other things like the
// tasks added ... also any other actions done except the completed tasks
// since we already have a logging for it and clicking on buttons around the
// app but the rest should go there, have a max of 70 tracked logs of this
// kind."
//
// Split of responsibilities:
//   `logs`        → task completions ONLY (score breakdown audit trail)
//   `activityLogs`→ every OTHER tracked/mutating action (task added,
//                   deleted, edited, markers, categories, difficulties,
//                   settings, working-on, deadlines, threads, data
//                   folder moves, manual backups, log clears, ...)
//
// Plain navigation/view button clicks are NOT logged (user explicitly
// excluded them). Completion is NOT logged here (already in `logs`).
//
// Like the rest of core this module is PURE: timestamps and ids are passed
// in as arguments, nothing reads the clock here.

// Cap: keep the newest 70 activity entries (user request 2026-12-02).
const ACTIVITY_LOG_KEEP = 70

// Canonical kind vocabulary. Every client appending an entry should use one
// of these kinds so the Settings display shows consistent chips. Unknown
// kinds are still appended/healed (forward compat) — the vocabulary is a
// convention, not a gate.
const ACTIVITY_KINDS = {
  'task-added': 'Task added',
  'task-deleted': 'Task deleted',
  'task-edited': 'Task edited',
  'thread-created': 'Thread created',
  'deadline-set': 'Deadline set',
  'deadline-cleared': 'Deadline cleared',
  'marker-added': 'Marker added',
  'marker-deleted': 'Marker deleted',
  'marker-note-updated': 'Marker note updated',
  'category-created': 'Category created',
  'category-updated': 'Category updated',
  'difficulty-added': 'Difficulty added',
  'difficulty-updated': 'Difficulty updated',
  'settings-changed': 'Settings changed',
  'working-on-added': 'Working On added',
  'working-on-removed': 'Working On removed',
  'working-on-cleared': 'Working On cleared',
  'randomizer-pick': 'Randomizer pick',
  'board-reordered': 'Board reordered',
  'recurring-auto-added': 'Recurring task auto-added',
  'deadline-auto-added': 'Deadline task auto-added',
  'backup-created': 'Backup created',
  'data-folder-moved': 'Data folder moved',
  'logs-cleared': 'Logs cleared',
  'activity-logs-cleared': 'Activity log cleared'
}

// Append one entry to an activity log array, capped to the newest
// ACTIVITY_LOG_KEEP entries. PURE: returns a NEW array, never mutates.
// Accepts garbage input defensively (null/undefined → treated as empty).
function appendActivityLog(entries, entry, keep = ACTIVITY_LOG_KEEP) {
  const list = Array.isArray(entries) ? entries : []
  const next = [...list, entry]
  if (next.length > keep) {
    return next.slice(next.length - keep)
  }
  return next
}

// Heal-time cap (validateAndHealData uses this so every client agrees on
// the same window even when another device wrote more entries).
function capActivityLog(entries, keep = ACTIVITY_LOG_KEEP) {
  if (!Array.isArray(entries)) return []
  if (entries.length > keep) {
    return entries.slice(entries.length - keep)
  }
  return entries
}

module.exports = {
  ACTIVITY_LOG_KEEP,
  ACTIVITY_KINDS,
  appendActivityLog,
  capActivityLog
}
