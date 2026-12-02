// schema.js — schema version gate + idempotent validate & heal.
// The gate is the ONLY authority on whether a tracker.json may be loaded:
// a file written by a NEWER app version (numeric schemaVersion > 1) is
// refused, never silently healed downgraded. Missing/non-number is
// treated as 1 (legacy files).

const { createDefaultData } = require('./defaults')
const { capActivityLog } = require('./activitylog')

// Completion log window (user request 2026-12-02: "Logs are capped at 500
// entries. i would like to change that and cap it to 20 entries"). Kept here
// so every client (desktop, mobile, healing) uses the same number.
const COMPLETION_LOG_KEEP = 20

// Returns { ok: true } when the file may be loaded, or
// { ok: false, schemaVersion, message } when it must be refused.
function checkSchemaVersion(data) {
  const sv = data && typeof data === 'object' ? data.schemaVersion : undefined
  if (typeof sv === 'number' && sv > 1) {
    return {
      ok: false,
      schemaVersion: sv,
      message: `SCHEMA_VERSION_TOO_NEW:${sv}`
    }
  }
  return { ok: true }
}

// Validate and heal data.
// NOTE: healing is idempotent — healing an already-valid file returns a
// deep-equal structure. In particular meta.updatedAt is NOT touched here:
// bumping it on every load caused a rewrite on every start (and endless
// Syncthing churn). Mutating actions bump updatedAt explicitly when saving.
function validateAndHealData(data) {
  if (!data) {
    return createDefaultData()
  }

  const healed = { ...data }

  // Ensure required sections exist
  if (!healed.schemaVersion) healed.schemaVersion = 1
  if (!healed.meta) healed.meta = { createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() }
  if (!healed.settings) healed.settings = {}
  if (!healed.difficulties) healed.difficulties = []
  if (!healed.categories) healed.categories = []
  if (!healed.markers) healed.markers = []
  if (!healed.board) healed.board = []
  if (!healed.tasks) healed.tasks = []

  // Heal board: ensure all active tasks are on board
  const activeTasks = healed.tasks.filter(t => !t.completion)
  const boardTaskIds = healed.board
    .filter(item => item.type === 'task')
    .map(item => item.taskId)

  for (const task of activeTasks) {
    if (!boardTaskIds.includes(task.id)) {
      healed.board.push({ type: 'task', taskId: task.id })
    }
  }

  // Heal board: remove references to missing tasks
  healed.board = healed.board.filter(item => {
    if (item.type === 'task') {
      return healed.tasks.some(t => t.id === item.taskId && !t.completion)
    }
    if (item.type === 'marker') {
      return healed.markers.some(m => m.id === item.markerId)
    }
    return true
  })

  // Initialize workingOn array if missing
  if (!healed.workingOn) healed.workingOn = []

  // Initialize logs array if missing
  if (!healed.logs) healed.logs = []

  // Cap completion logs at COMPLETION_LOG_KEEP entries (was 500 before
  // v1.3.0 — user request 2026-12-02) to prevent unbounded growth
  if (healed.logs.length > COMPLETION_LOG_KEEP) {
    healed.logs = healed.logs.slice(healed.logs.length - COMPLETION_LOG_KEEP)
  }

  // Initialize the activity (audit) log array if missing and cap it at
  // the newest 70 entries (v1.3.0 — second log stream, see
  // src/activitylog.js for the full rule set)
  healed.activityLogs = capActivityLog(healed.activityLogs || [])

  // Heal workingOn: remove IDs of tasks that no longer exist or are completed
  healed.workingOn = healed.workingOn.filter(taskId => {
    const task = healed.tasks.find(t => t.id === taskId)
    return task && !task.completion
  })

  // Sanitize all task text fields to ensure they're strings
  healed.tasks = healed.tasks.map(task => {
    if (!task) return task
    return {
      ...task,
      text: typeof task.text === 'string' ? task.text : String(task.text ?? '')
    }
  })

  return healed
}

module.exports = { checkSchemaVersion, validateAndHealData, COMPLETION_LOG_KEEP }
