# tracker.json — Data Schema (schemaVersion 1)

The single source of truth for the on-disk format, written from the
implementation: `packages/core` (`createDefaultData`, `validateAndHealData`,
`checkSchemaVersion`, scoring) and the Electron main process
(`desktop/electron/main.cjs`), which is the only component that touches the
filesystem on desktop.

**Normative rule:** this document describes what the code does today. Any
change to these rules is a **breaking change to the drift contract**: bump
`@performance-tracker/core`'s version, regenerate the golden fixtures
(`packages/core/scripts/generate-expected.cjs`), and update this file in the
same commit. The Android app must produce byte-for-byte comparable scores and
healing output from the same file (see the dual-runtime fixture tests).

---

## File conventions

| Topic | Rule |
|---|---|
| Encoding | UTF-8 JSON |
| Serialization | `JSON.stringify(data, null, 2)` (2-space indent) |
| Writes | Atomic: write `<file>.tmp`, then rename over the target |
| Rewrite guard | Persist only when the serialized output **differs** from the last known content — an unchanged load must never rewrite the file (anti-churn for Syncthing) |
| Backups | `.backups/tracker-<timestamp>.json` next to the data file; last 30 kept. The desktop app writes one automatically on every app start (plus manual "Backup Now" / pre-move copies); Android rotates the same naming scheme in its app-private `.backups/` window before every write |
| Dates (calendar) | `YYYY-MM-DD` in the **completing device's local calendar** |
| Dates (instants) | Full ISO 8601 timestamps, e.g. `2026-01-06T10:00:00.000Z` |

---

## Top-level structure

```json
{
  "schemaVersion": 1,
  "meta":    { "createdAt": "...", "updatedAt": "..." },
  "settings":     { ... },
  "difficulties": [ ... ],
  "categories":   [ ... ],
  "markers":      [ ... ],
  "board":        [ ... ],
  "tasks":        [ ... ],
  "workingOn":    [ ... ],
  "logs":         [ ... ]
}
```

### `schemaVersion` — number

- **Must be a number.** Missing, `null`, or a non-number (e.g. `"2"`) is
  treated as `1` (legacy files predate the field).
- If it is a **number greater than 1**, the file was written by a newer app
  and is **REFUSED** — never silently healed downgraded. The desktop main
  process rejects the load (`SCHEMA_VERSION_TOO_NEW:<n>` via IPC) and the
  renderer shows a dedicated "file is from a newer version" screen; the file
  is left untouched. Second clients must show a clear error screen with the
  encountered version.
- `validateAndHealData` stamps `schemaVersion: 1` only when it is missing.

### `meta` — object

| Field | Type | Meaning |
|---|---|---|
| `createdAt` | ISO timestamp | Set once when the file is first created |
| `updatedAt` | ISO timestamp | Bumped by **mutating actions at save time** (task added, task completed, settings changed, …). It is **NOT** bumped by loading/healing — healing is idempotent and must never cause a rewrite by itself. |

Second-client semantics: `updatedAt` is wall-clock of whichever device last
mutated data; it carries no ordering guarantee beyond best effort. Do not use
it for merge decisions.

### `settings` — object

All fields optional at runtime (code falls back per below); `createDefaultData`
writes the defaults in parentheses.

| Field | Type | Default | Meaning |
|---|---|---|---|
| `theme` | `"system" \| "light" \| "dark"` | `"system"` | UI theme; `system` follows OS preference |
| `weekStartsOn` | `0 \| 1` | `1` | 0 = Sunday, 1 = Monday; used by week reviews |
| `heatmapMode` | `"score" \| "count"` | `"score"` | Heatmap cell value: day score vs completed-task count |
| `fatigueIncrement` | number | `0.10` | Per-task fatigue step (see Scoring) |
| `fatigueCap` | number | `3.0` | Upper bound of the fatigue multiplier |
| `multiSelectModifier` | `"ctrl" \| "shift" \| "alt"` | `"ctrl"` | Modifier used for multi-select on the board |
| `consecutiveMarkerMargin` | CSS length string | `"150px"` | Vertical margin between consecutive markers (desktop layout) |
| `flowStateColor` | CSS color string | `"#8b5cf6"` | Highlight color for the "working on" state |
| `appIcon` | `"gradient" \| "ember"` | `"gradient"` | App icon theme |
| `dashboard` | object | `{}` | Map of dashboard card id → `boolean`; a card is visible unless explicitly `false` |

Second-client note: `consecutiveMarkerMargin`, `flowStateColor` and
`dashboard` affect desktop presentation only; mobile may read and preserve
them (write back untouched) but is not required to render them.

### `difficulties` — array

| Field | Type | Meaning |
|---|---|---|
| `id` | string (uuid v4) | Stable identifier |
| `label` | string | Display name ("Easy" … "Very Hard") |
| `score` | number | Base points for tasks completed at this difficulty |
| `color` | CSS color string | UI color |
| `order` | number | Sort position |
| `active` | boolean | Soft-delete flag; inactive entries stay in the file |

Defaults: Easy 1, Medium 2, Hard 3, Very Hard 5.

### `categories` — array

| Field | Type | Meaning |
|---|---|---|
| `id` | string (uuid v4) | Stable identifier |
| `name` | string | Display name |
| `color` | CSS color string | UI color |
| `order` | number | Sort position |
| `active` | boolean | Soft-delete flag |
| `priorityMultiplier` | number | **Undocumented until now.** Multiplies the task's score at completion time; only a numeric value is applied (anything else means `1.0`). Desktop UI creates categories with `1`. Applies in BOTH `calculateTaskScoreBreakdown` and `calculateDayScore`. |
| `note` | string, optional | **v1.1.0.** Category-level note. Editing a marker's note from the board writes the SAME note to the category and to every marker of that category (user request 2026-11-17: "category note applies to all markers of the same category"); newly created markers inherit it. Legacy per-marker `markers[].note` values keep displaying; the first edit syncs them. |
| `recurringTasks` | array, optional | **v1.1.0.** Weekday-scheduled pre-loaded tasks: `[{ id, text, days: [0..6] (JS `getDay`, 0=Sunday), lastRun?: 'YYYY-MM-DD', active?: boolean }]`. On every app start each due-and-not-yet-run config materializes ONE task instance inside the category's board section, added to `workingOn` automatically, with `lastRun` stamped (core `materializeRecurringTasks` — idempotent per calendar day, sync-safe because the stamp lives in this same file). |

### `markers` — array (marker entities)

| Field | Type | Meaning |
|---|---|---|
| `id` | string (uuid v4) | Referenced by board marker items (`markerId`) |
| `categoryId` | string | The category this marker instantiates on the board |
| `createdAt` / `updatedAt` | ISO timestamps | Bookkeeping |
| `note` | string, optional | Free-text note editable from the board |

### `board` — array (board layout)

Ordered list of items defining what appears on the board and in which order.
Healing guarantees every **active** task has an entry and removes entries
pointing at missing/completed tasks or missing markers.

```json
{ "id": "…", "type": "task",   "taskId": "…" }
{ "id": "…", "type": "marker", "markerId": "…" }
```

- `id` is optional (heal-inserted entries omit it); `type` is required.
- Task items reference `tasks[].id` via `taskId`; marker items reference
  `markers[].id` via `markerId`.
- The `id` fields of the board items themselves are NOT stable identifiers
  for business rules — always resolve through `taskId`/`markerId`.

### `tasks` — array

| Field | Type | Meaning |
|---|---|---|
| `id` | string (uuid v4) | Stable identifier |
| `text` | string | Task text; healing coerces non-strings with `String()` |
| `createdAt` | ISO timestamp | When the task was typed |
| `updatedAt` | ISO timestamp, optional | Written by desktop on create; not otherwise maintained |
| `completion` | object \| `null` | `null`/absent = active task; present = completed |
| `deadline` | `YYYY-MM-DD`, optional | **v1.1.0.** Optional calendar deadline (user request: "add DEADLINES to tasks"). Presentation only — never affects scoring or healing. Core `deadlineState(deadline, today)` classifies overdue / due today / future so every client colors chips identically. |
| `deadlineAutoAdded` | `YYYY-MM-DD`, optional | **v1.2.0.** Stamp written by core `applyDueDeadlines` when a task's deadline day is reached and it joins `workingOn` automatically. Equal to the task's CURRENT deadline ⇒ never auto-added again for that deadline (a manual removal sticks); setting a new deadline re-arms the behavior. |
| `threadOf` | string, optional | **v1.1.0.** Id of the task this one continues (the "thread" feature). Continuations carry the same base text plus a ` #N` suffix (`#2`, `#3`, …); core `createThreadContinuation` builds them. Present ⇒ the task belongs to a thread; absent ⇒ standalone. |
| `recurringOf` | string, optional | **v1.1.0.** Id of the `categories[].recurringTasks` entry that materialized this task instance. Presentation badge only. |

#### `completion` object

| Field | Type | Meaning |
|---|---|---|
| `completedDate` | `YYYY-MM-DD` | **Local calendar date of the completing device** — this keys day scores, heatmap and reviews. A completion at 23:30 UTC+0 and one at 00:30 the next day in UTC+2 land on different days by design. Second clients MUST derive this from their own local calendar date at completion time, never from UTC. |
| `completedAt` | ISO timestamp | Exact instant; used for **fatigue ordering** (see Scoring) |
| `difficultyId` | string | References `difficulties[].id`; unknown id ⇒ base score 0, label "Unknown" |
| `categoryId` | string \| `null` | Category **assigned at completion time** by the completing client (see derivation below); scoring uses this, NOT the board position |
| `note` | string | Optional completion note |

**Category derivation rule (strict):** a task's category comes ONLY from the
board position at completion time — there must be a marker item directly
above AND a marker item directly below on the board, and the two referenced
marker entities must carry the **same** `categoryId`. Everything else ⇒
`null`. The completing client resolves board marker items through
`markers[].markerId → markers[].categoryId`. Once written, `completion
.categoryId` is **frozen against board rearrangement** — but since v1.1.0
the user may explicitly EDIT it after completion (Reviews ▸ task details on
desktop); the edit rewrites `completion.categoryId` and refreshes the
matching `logs` entry. Day scores recompute live from the completion data,
so the change is reflected everywhere immediately.

**Thread rule (v1.1.0):** `threadOf` chains are walked by core
`threadRootOf`/`threadTasks`; the next continuation number is
`threadTasks(...).length + 1` so completed members still count (their effort
is already registered and must not be double-created). The ` #N` suffix is
presentation — membership and numbering come from the structural links,
never from parsing task text.

### `workingOn` — array of task ids

Task ids currently "in progress" (the Working-On feature). Healing drops ids
whose task no longer exists or is already completed. Order is meaningful
(stack order, newest last). Since v1.1.0 the **display** order in the
Working-On popup/sheet is category priority first (core
`sortWorkingOnByPriority`: `priorityMultiplier` DESC, stable insertion order
within a priority, uncategorized last) — the persisted array keeps its stack
semantics so healing and sync stay untouched. The desktop popup also offers
"Clear all" (empties the array — deselects every task from working on).

### `logs` — array, capped at 20

Completion audit trail; **every entry is appended by the completing client at
completion time**. Newest entries have the newest timestamps; when the cap is
exceeded the oldest entries are dropped (desktop keeps the newest 20 on both
save and heal; the window was 500 before v1.3.0 — user request 2026-12-02:
"cap it to 20 entries"). The constant is exported from core as
`COMPLETION_LOG_KEEP`.

| Field | Type | Meaning |
|---|---|---|
| `id` | string (uuid v4) | Entry id |
| `timestamp` | ISO timestamp | Completion instant (equals `completedAt`) |
| `taskId` / `taskText` | string | Denormalized copy of the task identity |
| `difficultyLabel` / `difficultyColor` | string | Resolved difficulty display values |
| `categoryName` / `categoryColor` | string \| `null` | Resolved category display values |
| `priorityMultiplier` | number | Category multiplier applied |
| `fatigueMultiplier` | number | Fatigue multiplier applied |
| `basePoints` | number | Difficulty score |
| `finalScore` | number | `round(basePoints × fatigueMultiplier × priorityMultiplier, 2)` |

### `activityLogs` — array, capped at 70 (v1.3.0)

The SECOND log stream — the activity (audit) trail. User request
2026-12-02: "i would like to see other things like the tasks added ... also
any other actions done except the completed tasks since we already have a
logging for it and clicking on buttons around the app but the rest should go
there, have a max of 70 tracked logs of this kind." Everything tracked that
is NOT a completion and NOT a plain navigation click lands here: tasks
added / deleted / edited, threads, deadlines, markers, categories,
difficulties, settings changes, Working-On changes, Randomizer picks, board
reorders, recurring / deadline auto-adds, manual backups, data folder
moves, and log clears. Pure helpers live in core (`appendActivityLog`,
`capActivityLog`, `ACTIVITY_LOG_KEEP`, `ACTIVITY_KINDS`).

| Field | Type | Meaning |
|---|---|---|
| `id` | string (uuid v4) | Entry id |
| `timestamp` | ISO timestamp | Action instant |
| `kind` | string | One of the canonical `ACTIVITY_KINDS` (e.g. `task-added`, `marker-deleted`, `settings-changed`, `randomizer-pick`, ...) |
| `text` | string \| `null` | The subject of the action (task text, category name, setting key...), when one exists |

---

## Scoring (the one formula)

```
fatigueMultiplier(i) = min(1.0 + i × fatigueIncrement, fatigueCap)

task score  = basePoints × fatigueMultiplier(i) × priorityMultiplier
day score   = Σ task scores over the day, tasks ordered by completedAt ascending
```

- `i` is the **0-based position** of the task within its `completedDate`,
  ordered by `completedAt` ascending; ties are broken by **iteration order**
  (stable sort, ES2019+ in every supported runtime).
- `basePoints` is the difficulty's `score` (unknown difficulty ⇒ 0).
- `priorityMultiplier` is the completed category's numeric
  `priorityMultiplier` (default `1.0`).
- Single-task breakdowns (`calculateTaskScoreBreakdown`, used for `logs`)
  count **strictly earlier** completions on the same date to derive `i`;
  with a `completedAt` tie, all tied tasks report the same `i` while the day
  total still advances positions per iteration order. This asymmetry is
  intentional and locked by `tracker-cap-day` fixture.
- `calculateDayScore` is **canonical/multiplicative** — it must never be
  reimplemented as an additive accumulator (`+increment` per task), which
  drifts from `1.0 + i×increment` in floating point by ~1e-14 per day. The
  golden fixtures fail on such a divergence.
- Breakdown `finalScore` values are rounded to 2 decimals for display/log
  purposes; **day scores are NOT rounded** — they are exact sums.

## Healing (validateAndHealData) — normative behavior

Healing is **idempotent** and must be identical on every platform. It:

1. Returns `createDefaultData()` for null/missing input.
2. Stamps `schemaVersion: 1` when missing; refuses (caller's job) when > 1.
3. Ensures `meta`, `settings`, `difficulties`, `categories`, `markers`,
   `board`, `tasks` exist (empty structures when missing; a missing `meta`
   gets fresh timestamps — the only place healing may introduce "now").
4. Appends board task items for active tasks missing from the board.
5. Removes board items referencing missing tasks, completed tasks, or
   missing markers (order of remaining items is preserved).
6. Initializes `workingOn`/`logs` to `[]` when missing; caps `logs` at the
   newest 20 entries. Initializes `activityLogs` to `[]` and caps it at the
   newest 70 (v1.3.0; a pre-v1.3.0 file gets the field added exactly once —
   the migration is one-shot so there is no rewrite churn afterwards).
7. Drops `workingOn` ids whose task is missing or completed.
8. Coerces every `tasks[].text` to a string.
9. **Never** touches `meta.updatedAt` or any timestamp that is already
   present — healing a valid file yields a byte-identical serialization.

## Second-client semantics summary (for the Android app)

- `completedDate` = completing device's **local** calendar date.
- Fatigue ordering sorts by `completedAt` ascending; ties break by iteration
  order.
- Category at completion = strict marker-above/marker-below same-id rule
  evaluated against the board layout **at that moment**; stored on the
  completion, never recomputed later.
- Only mutating actions bump `meta.updatedAt`; loads never rewrite the file.
- Identical input file ⇒ identical day scores, breakdowns, healed output —
  proven by the dual-runtime fixture tests (Vitest under Node, Jest under
  jest-expo/Hermes).
