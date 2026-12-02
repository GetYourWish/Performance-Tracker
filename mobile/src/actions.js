// actions.js — the pure mutation transforms the Android app applies to
// tracker.json data. Every function mirrors the EXACT desktop behavior
// (desktop/src/components/Board.jsx / App.jsx / Settings.jsx) and goes
// through @performance-tracker/core, so both apps write byte-identical
// structures from the same base. Inputs are never mutated.
//
// Every function takes an explicit `now` ISO timestamp (the mutation's
// wall-clock moment) — no hidden Date.now(), fully testable.

import {
  generateId,
  getTaskCategory,
  calculateTaskScoreBreakdown,
  createThreadContinuation as coreCreateThreadContinuation,
  COMPLETION_LOG_KEEP
} from '@performance-tracker/core'
import { withActivityLog } from './activityLog.js'

function withMeta(data, now) {
  return { ...data, meta: { ...(data.meta || {}), updatedAt: now } }
}

// --- Tasks ---------------------------------------------------------------

// v1.6.0 mobile parity (AGENT.md): every mutating action now appends the
// same `activityLogs` entry (kind + text) the desktop app writes for the
// same action, so both writers keep tracker.json in agreement. Completions
// are excluded (they have their own `logs` stream) exactly like on desktop.

// desktop Board.handleCreateTask: new task + board PREPEND
export function createTask(data, text, now) {
  const newTask = {
    id: generateId(),
    text,
    createdAt: now,
    updatedAt: now,
    completion: null
  }
  const next = withMeta(
    {
      ...data,
      tasks: [...(data.tasks || []), newTask],
      board: [{ type: 'task', taskId: newTask.id }, ...(data.board || [])]
    },
    now
  )
  // desktop parity: task-added with the task text
  return withActivityLog(next, { kind: 'task-added', text }, now)
}

// desktop Board.handleAddTaskBelowMarker — insert right below the marker item
export function addTaskBelowMarker(data, markerId, text, now) {
  const board = data.board || []
  const insertIndex = board.findIndex(
    item => item.type === 'marker' && item.markerId === markerId
  )
  if (insertIndex === -1) return withMeta(data, now)

  const newTask = {
    id: generateId(),
    text,
    createdAt: now,
    updatedAt: now,
    completion: null
  }
  const updatedBoard = [
    ...board.slice(0, insertIndex + 1),
    { type: 'task', taskId: newTask.id },
    ...board.slice(insertIndex + 1)
  ]
  const next = withMeta({ ...data, tasks: [...(data.tasks || []), newTask], board: updatedBoard }, now)
  // desktop parity: task-added (desktop logs null text because its task is
  // created empty and typed afterwards; mobile receives the final text here)
  return withActivityLog(next, { kind: 'task-added', text }, now)
}

// desktop Board.handleUpdateTask
export function updateTaskText(data, taskId, text, now) {
  const next = withMeta(
    {
      ...data,
      tasks: (data.tasks || []).map(t =>
        t.id === taskId ? { ...t, text, updatedAt: now } : t
      )
    },
    now
  )
  // desktop parity: task-edited with the new text
  return withActivityLog(next, { kind: 'task-edited', text }, now)
}

// desktop Board.handleDeleteTask — also drops board + workingOn references
export function deleteTask(data, taskId, now) {
  const deletedText = (data.tasks || []).find(t => t.id === taskId)?.text || null
  const next = withMeta(
    {
      ...data,
      tasks: (data.tasks || []).filter(t => t.id !== taskId),
      board: (data.board || []).filter(
        item => !(item.type === 'task' && item.taskId === taskId)
      ),
      workingOn: (data.workingOn || []).filter(id => id !== taskId)
    },
    now
  )
  // desktop parity: task-deleted with the deleted task's text
  return withActivityLog(next, { kind: 'task-deleted', text: deletedText }, now)
}

// desktop Reviews TaskDetailPopup — edit a completed task's note, completion
// time and/or completion date (the "worked past midnight" correction). Only
// the provided keys are merged into the existing completion object; the
// untouched keys (difficultyId, categoryId) stay exactly as scored.
// v1.1.0: a categoryId patch now ALSO refreshes the matching logs entry
// (desktop parity — the Logs tab must never contradict the reviews after a
// category edit on a completed task).
export function updateTaskCompletion(data, taskId, patch, now) {
  let next = {
    ...data,
    tasks: (data.tasks || []).map(t =>
      t.id === taskId
        ? { ...t, updatedAt: now, completion: { ...t.completion, ...patch } }
        : t
    )
  }

  if (patch && Object.prototype.hasOwnProperty.call(patch, 'categoryId')) {
    const updatedTask = next.tasks.find(t => t.id === taskId)
    if (updatedTask && updatedTask.completion) {
      const settings = data.settings || {}
      const breakdown = calculateTaskScoreBreakdown(
        updatedTask,
        next.tasks.filter(t => t.completion),
        data.difficulties || [],
        settings.fatigueIncrement || 0.10,
        settings.fatigueCap || 3.0,
        data.categories || []
      )
      next = {
        ...next,
        logs: (data.logs || []).map(log =>
          log.taskId === taskId
            ? {
                ...log,
                difficultyLabel: breakdown.difficultyLabel,
                difficultyColor: breakdown.difficultyColor,
                categoryName: breakdown.categoryName,
                categoryColor: breakdown.categoryColor,
                priorityMultiplier: breakdown.priorityMultiplier,
                fatigueMultiplier: breakdown.fatigueMultiplier,
                basePoints: breakdown.basePoints,
                finalScore: breakdown.finalScore
              }
            : log
        )
      }
    }
  }

  return withMeta(next, now)
}

// desktop Board.handleToggleWorkingOn
export function toggleWorkingOn(data, taskId, now) {
  const current = data.workingOn || []
  const wasOn = current.includes(taskId)
  const workingOn = wasOn
    ? current.filter(id => id !== taskId)
    : [...current, taskId]
  const next = withMeta({ ...data, workingOn }, now)
  // desktop parity: working-on-removed / working-on-added with task text
  return withActivityLog(
    next,
    {
      kind: wasOn ? 'working-on-removed' : 'working-on-added',
      text: (data.tasks || []).find(t => t.id === taskId)?.text || null
    },
    now
  )
}

// v1.1.0 — desktop WorkingOnPopup "Clear All" (user request 2026-11-17):
// deselect EVERY task from working on (empty the array).
export function clearWorkingOn(data, now) {
  const next = withMeta({ ...data, workingOn: [] }, now)
  // desktop parity: working-on-cleared
  return withActivityLog(next, { kind: 'working-on-cleared', text: null }, now)
}

// desktop Board.handleRandomizeTask write: the dice-picked task is APPENDED
// to workingOn. The desktop only calls onSave when the id is NOT already
// present; when it somehow is, this returns the input object untouched so
// the store's no-change-no-write skips the disk cycle entirely.
export function addWorkingOn(data, taskId, now) {
  const current = data.workingOn || []
  if (current.includes(taskId)) return data
  const next = withMeta({ ...data, workingOn: [...current, taskId] }, now)
  // desktop parity: the randomizer's pick is logged with the picked text
  return withActivityLog(
    next,
    {
      kind: 'randomizer-pick',
      text: (data.tasks || []).find(t => t.id === taskId)?.text || null
    },
    now
  )
}

// desktop Board.handleCompletionConfirm — THE completion flow.
// Category derivation uses core getTaskCategory (strict marker-above/
// marker-below same-category rule) — the same rule the desktop board
// implements inline; core is the shared canonical implementation.
export function completeTask(data, { taskId, difficultyId, date, note }, now) {
  const boardItems = data.board || []
  const markers = data.markers || []
  const categories = data.categories || []
  const settings = data.settings || {}
  const difficulties = data.difficulties || []

  const taskIndex = boardItems.findIndex(
    item => item.type === 'task' && item.taskId === taskId
  )
  const category = getTaskCategory(taskIndex, boardItems, markers, categories)
  const categoryId = category ? category.id : null

  const completedTask = {
    id: taskId,
    text: (data.tasks || []).find(t => t.id === taskId)?.text || '',
    completion: {
      completedDate: date,
      completedAt: now,
      difficultyId,
      categoryId,
      note: note || ''
    }
  }

  const allCompleted = [...(data.tasks || []).filter(t => t.completion), completedTask]
  const breakdown = calculateTaskScoreBreakdown(
    completedTask,
    allCompleted,
    difficulties,
    settings.fatigueIncrement || 0.10,
    settings.fatigueCap || 3.0,
    categories
  )

  const logEntry = {
    id: generateId(),
    timestamp: now,
    taskId,
    taskText: completedTask.text,
    difficultyLabel: breakdown.difficultyLabel,
    difficultyColor: breakdown.difficultyColor,
    categoryName: breakdown.categoryName,
    categoryColor: breakdown.categoryColor,
    priorityMultiplier: breakdown.priorityMultiplier,
    fatigueMultiplier: breakdown.fatigueMultiplier,
    basePoints: breakdown.basePoints,
    finalScore: breakdown.finalScore
  }

  // v1.5.0: completion log window is 20 entries (user request 2026-12-02,
  // "cap it to 20 entries"; was 500). The constant lives in core so every
  // client + healing agree on the same number.
  const existingLogs = data.logs || []
  const updatedLogs =
    existingLogs.length >= COMPLETION_LOG_KEEP
      ? [...existingLogs.slice(existingLogs.length - (COMPLETION_LOG_KEEP - 1)), logEntry]
      : [...existingLogs, logEntry]

  return withMeta(
    {
      ...data,
      tasks: (data.tasks || []).map(t =>
        t.id === taskId
          ? {
              ...t,
              completion: {
                completedDate: date,
                completedAt: now,
                difficultyId,
                categoryId,
                note: note || ''
              }
            }
          : t
      ),
      board: boardItems.filter(
        item => !(item.type === 'task' && item.taskId === taskId)
      ),
      workingOn: (data.workingOn || []).filter(id => id !== taskId),
      logs: updatedLogs
    },
    now
  )
}

// --- Markers & categories ------------------------------------------------

// desktop Board.handleAddMarker — marker entity + board item APPENDED at end.
// v1.1.0: the marker inherits the CATEGORY-level note (user request: the
// category note applies to all markers of the same category).
export function addMarker(data, categoryId, now) {
  const newMarker = {
    id: generateId(),
    categoryId,
    createdAt: now,
    updatedAt: now
  }
  const category = (data.categories || []).find(c => c.id === categoryId)
  if (category && typeof category.note === 'string' && category.note.trim() !== '') {
    newMarker.note = category.note
  }
  const next = withMeta(
    {
      ...data,
      markers: [...(data.markers || []), newMarker],
      board: [...(data.board || []), { type: 'marker', markerId: newMarker.id }]
    },
    now
  )
  // desktop parity: marker-added with the category name
  return withActivityLog(next, { kind: 'marker-added', text: category?.name || null }, now)
}

// desktop Board.handleDeleteMarker
export function deleteMarker(data, markerId, now) {
  const deleted = (data.markers || []).find(m => m.id === markerId)
  const deletedCategoryName =
    (data.categories || []).find(c => c.id === deleted?.categoryId)?.name || null
  const next = withMeta(
    {
      ...data,
      markers: (data.markers || []).filter(m => m.id !== markerId),
      board: (data.board || []).filter(
        item => !(item.type === 'marker' && item.markerId === markerId)
      )
    },
    now
  )
  // desktop parity: marker-deleted with the marker's category name
  return withActivityLog(next, { kind: 'marker-deleted', text: deletedCategoryName }, now)
}

// desktop Board.handleUpdateMarkerNote — v1.1.0 category-wide sync (user
// request 2026-11-17: "make the category note apply to all markers of the
// same category wihtout me having to add it everytime"). The edited marker's
// category is resolved; EVERY marker of that category receives the same
// note and the category entity stores it as the source of truth so future
// markers inherit it (see addMarker).
export function updateMarkerNote(data, markerId, note, now) {
  const trimmed = String(note || '').trim()
  const markers = data.markers || []
  const edited = markers.find(m => m.id === markerId)
  const categoryId = edited ? edited.categoryId : null

  const next = {
    ...data,
    markers: markers.map(m =>
      m.id === markerId || (categoryId && m.categoryId === categoryId)
        ? { ...m, note: trimmed, updatedAt: now }
        : m
    )
  }
  if (categoryId) {
    next.categories = (data.categories || []).map(c =>
      c.id === categoryId ? { ...c, note: trimmed } : c
    )
  }
  const withMetaNext = withMeta(next, now)
  // desktop parity: marker-note-updated with the marker's category name
  const noteCategoryName = (data.categories || []).find(c => c.id === categoryId)?.name || null
  return withActivityLog(withMetaNext, { kind: 'marker-note-updated', text: noteCategoryName }, now)
}

// v1.1.0 — desktop Board.handleCreateThreadTask (user request 2026-11-17):
// "threads" for work spanning multiple days. Same base text + " #N" suffix,
// inserted DIRECTLY BELOW the source task, linked via task.threadOf. All
// numbering logic lives in core createThreadContinuation (both apps agree).
export function createThreadTask(data, taskId, now) {
  const allTasks = data.tasks || []
  const sourceTask = allTasks.find(t => t.id === taskId)
  if (!sourceTask) return withMeta(data, now)

  const newTask = coreCreateThreadContinuation({
    sourceTask,
    tasks: allTasks,
    now,
    generateId
  })

  const board = data.board || []
  const sourceIndex = board.findIndex(
    item => item.type === 'task' && item.taskId === taskId
  )
  const insertIndex = sourceIndex === -1 ? board.length : sourceIndex + 1
  const updatedBoard = [
    ...board.slice(0, insertIndex),
    { type: 'task', taskId: newTask.id },
    ...board.slice(insertIndex)
  ]

  const next = withMeta(
    { ...data, tasks: [...allTasks, newTask], board: updatedBoard },
    now
  )
  // desktop parity: thread-created with the new task's text
  return withActivityLog(next, { kind: 'thread-created', text: newTask.text }, now)
}

// v1.1.0 — desktop Board.handleSetDeadline (user request 2026-11-17):
// set ('YYYY-MM-DD') or clear ('' → field removed) a task's deadline.
// Presentation only — scoring untouched.
export function setDeadline(data, taskId, deadline, now) {
  const next = withMeta(
    {
      ...data,
      tasks: (data.tasks || []).map(t => {
        if (t.id !== taskId) return t
        const nextTask = { ...t, updatedAt: now }
        if (deadline) nextTask.deadline = deadline
        else delete nextTask.deadline // clear = the key is gone entirely
        return nextTask
      })
    },
    now
  )
  // desktop parity: deadline-set / deadline-cleared with the task text
  return withActivityLog(
    next,
    {
      kind: deadline ? 'deadline-set' : 'deadline-cleared',
      text: (data.tasks || []).find(t => t.id === taskId)?.text || null
    },
    now
  )
}

// desktop quick-create category (Board.handleQuickCreateCategory): appended,
// order = categories.length, priorityMultiplier 1, active.
export function createCategory(data, { name, color }, now) {
  const newCategory = {
    id: generateId(),
    name,
    color,
    order: (data.categories || []).length,
    active: true,
    priorityMultiplier: 1
  }
  const next = withMeta({ ...data, categories: [...(data.categories || []), newCategory] }, now)
  // desktop parity: category-created with the new name
  return withActivityLog(next, { kind: 'category-created', text: name }, now)
}

// --- Difficulties (desktop Settings "Difficulties" tab) --------------------

// desktop Settings.handleAddDifficulty: label 'New Difficulty', score 1,
// color #60a5fa, order = length, active.
export function addDifficulty(data, now) {
  const newDifficulty = {
    id: `diff-${Date.now()}`,
    label: 'New Difficulty',
    score: 1,
    color: '#60a5fa',
    order: (data.difficulties || []).length,
    active: true
  }
  const next = withMeta(
    { ...data, difficulties: [...(data.difficulties || []), newDifficulty] },
    now
  )
  // desktop parity: difficulty-added with the label
  return withActivityLog(next, { kind: 'difficulty-added', text: newDifficulty.label }, now)
}

// desktop Settings.handleDifficultyUpdate — merge one field into a
// difficulty. Looked up BY ID (the desktop uses the rendered array index;
// the id survives a rebase between render and tap, the index does not).
export function updateDifficulty(data, difficultyId, patch, now) {
  const next = withMeta(
    {
      ...data,
      difficulties: (data.difficulties || []).map(d =>
        d.id === difficultyId ? { ...d, ...patch } : d
      )
    },
    now
  )
  // desktop parity: difficulty-updated with the (possibly renamed) label
  const updatedLabel = next.difficulties.find(d => d.id === difficultyId)?.label || null
  return withActivityLog(next, { kind: 'difficulty-updated', text: updatedLabel }, now)
}

// desktop Settings.handleMoveDifficulty — swap with the neighbor and rewrite
// every order value to the new index sequence (exactly what the desktop
// does after the swap).
export function moveDifficulty(data, difficultyId, direction, now) {
  const difficulties = data.difficulties || []
  const index = difficulties.findIndex(d => d.id === difficultyId)
  const newIndex = direction === 'up' ? index - 1 : index + 1
  if (index === -1 || newIndex < 0 || newIndex >= difficulties.length) {
    return withMeta(data, now)
  }
  const updated = [...difficulties]
  const tmp = updated[index]
  updated[index] = updated[newIndex]
  updated[newIndex] = tmp
  updated.forEach((d, i) => {
    d.order = i
  })
  const next = withMeta({ ...data, difficulties: updated }, now)
  // desktop parity: difficulty-updated (reorder) with the moved label
  return withActivityLog(
    next,
    { kind: 'difficulty-updated', text: difficulties[newIndex]?.label || null },
    now
  )
}

// --- Categories (desktop Settings "Categories" tab) -------------------------

// desktop Settings.handleAddCategory: name 'New Category', color #60a5fa,
// order = length, active, priorityMultiplier 1.
export function addCategory(data, now) {
  const newCategory = {
    id: `cat-${Date.now()}`,
    name: 'New Category',
    color: '#60a5fa',
    order: (data.categories || []).length,
    active: true,
    priorityMultiplier: 1
  }
  const next = withMeta({ ...data, categories: [...(data.categories || []), newCategory] }, now)
  // desktop parity: category-created with the new name
  return withActivityLog(next, { kind: 'category-created', text: newCategory.name }, now)
}

// desktop Settings.handleCategoryUpdate — merge one field, looked up BY ID.
export function updateCategory(data, categoryId, patch, now) {
  const next = withMeta(
    {
      ...data,
      categories: (data.categories || []).map(c =>
        c.id === categoryId ? { ...c, ...patch } : c
      )
    },
    now
  )
  // desktop parity: category-updated with the (possibly renamed) name
  const updatedName = next.categories.find(c => c.id === categoryId)?.name || null
  return withActivityLog(next, { kind: 'category-updated', text: updatedName }, now)
}

// desktop Settings.handleMoveCategory — swap + rewrite order values.
export function moveCategory(data, categoryId, direction, now) {
  const categories = data.categories || []
  const index = categories.findIndex(c => c.id === categoryId)
  const newIndex = direction === 'up' ? index - 1 : index + 1
  if (index === -1 || newIndex < 0 || newIndex >= categories.length) {
    return withMeta(data, now)
  }
  const updated = [...categories]
  const tmp = updated[index]
  updated[index] = updated[newIndex]
  updated[newIndex] = tmp
  updated.forEach((c, i) => {
    c.order = i
  })
  const next = withMeta({ ...data, categories: updated }, now)
  // desktop parity: category-updated (reorder) with the moved name
  return withActivityLog(
    next,
    { kind: 'category-updated', text: categories[newIndex]?.name || null },
    now
  )
}

// --- Logs (desktop Settings "Logs" tab) --------------------------------------

// desktop Settings "Clear Logs" — wipe the completion log history.
// v1.6.0 parity: the clear itself is logged (desktop logs-cleared).
export function clearLogs(data, now) {
  const next = withMeta({ ...data, logs: [] }, now)
  return withActivityLog(next, { kind: 'logs-cleared', text: null }, now)
}

// v1.6.0 — desktop "Clear Activity Log": wipe the activity log history; the
// clear is itself the LAST activity entry (desktop activity-logs-cleared).
export function clearActivityLogs(data, now) {
  const next = withMeta({ ...data, activityLogs: [] }, now)
  return withActivityLog(next, { kind: 'activity-logs-cleared', text: null }, now)
}

// --- Board layout --------------------------------------------------------

// desktop Board.handleDragEnd (single-item path): move one item after the
// anchor id ('__top__' = very top), or by ±1 for the move buttons.
export function moveItem(data, itemId, direction, now) {
  const board = data.board || []
  const idOf = item => (item.type === 'task' ? item.taskId : item.markerId)
  const itemIndex = board.findIndex(item => idOf(item) === itemId)
  if (itemIndex === -1) return withMeta(data, now)

  const newIndex = direction === 'up' ? itemIndex - 1 : itemIndex + 1
  if (newIndex < 0 || newIndex >= board.length) return withMeta(data, now)

  const newBoard = [...board]
  const tmp = newBoard[itemIndex]
  newBoard[itemIndex] = newBoard[newIndex]
  newBoard[newIndex] = tmp
  const next = withMeta({ ...data, board: newBoard }, now)
  // desktop parity: board-reordered
  return withActivityLog(next, { kind: 'board-reordered', text: null }, now)
}

// DraggableFlatList onDragEnd → ordered item ids → new board layout.
// Items not present in orderedIds keep their relative order at the end
// (defensive parity with desktop's insertion-point semantics).
export function reorderBoard(data, orderedIds, now) {
  const board = data.board || []
  const idOf = item => (item.type === 'task' ? item.taskId : item.markerId)
  const byId = new Map()
  for (const item of board) byId.set(idOf(item), item)

  const newBoard = []
  const consumed = new Set()
  for (const id of orderedIds) {
    const item = byId.get(id)
    if (item && !consumed.has(id)) {
      newBoard.push(item)
      consumed.add(id)
    }
  }
  for (const item of board) {
    if (!consumed.has(idOf(item))) newBoard.push(item)
  }
  const next = withMeta({ ...data, board: newBoard }, now)
  // desktop parity: board-reordered
  return withActivityLog(next, { kind: 'board-reordered', text: null }, now)
}

// --- Settings ------------------------------------------------------------

// desktop Settings.handleSettingChange — merge one key into data.settings.
// v1.6.0 parity: one settings-changed activity entry per changed key
// (desktop logs the setting key it changed).
export function updateSettings(data, patch, now) {
  let next = withMeta(
    { ...data, settings: { ...(data.settings || {}), ...patch } },
    now
  )
  for (const key of Object.keys(patch || {})) {
    next = withActivityLog(next, { kind: 'settings-changed', text: key }, now)
  }
  return next
}
