import { useState, useMemo } from 'react'
import { generateId, ACTIVITY_KINDS } from '@performance-tracker/core'
import { withActivityLog } from '../activityLog'

// Weekday labels for the recurring-task toggles. Index = JS getDay()
// convention used by the data model (0 = Sunday … 6 = Saturday) — the same
// convention core materializeRecurringTasks() matches against.
const WEEKDAY_LABELS = ['S', 'M', 'T', 'W', 'T', 'F', 'S']
const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

// Dashboard card visibility groups — static config moved to module scope
const DASHBOARD_VIS_GROUPS = [
  {
    group: 'Intensity',
    cards: [
      { id: 'avgDifficulty', label: 'Avg Difficulty' },
      { id: 'pointsPerTask', label: 'Points Per Task' },
      { id: 'intensityTrend', label: 'Intensity Trend' },
      { id: 'trueVsEffort', label: 'True vs Effort' }
    ]
  },
  {
    group: 'Records',
    cards: [
      { id: 'bestPeriods', label: 'Best Periods' },
      { id: 'streaks', label: 'Streaks' },
      { id: 'importantStreak', label: 'Important Streak' },
      { id: 'heaviestLift', label: 'Heaviest Lift' },
      { id: 'balanceDays', label: 'Balance Days' }
    ]
  },
  {
    group: 'Rhythm',
    cards: [
      { id: 'activeDays', label: 'Active Days' },
      { id: 'focusDepth', label: 'Focus Depth' },
      { id: 'weekdayBars', label: 'Weekday Bars' },
      { id: 'shelfTime', label: 'Shelf Time' },
      { id: 'powerHours', label: 'Power Hours' }
    ]
  },
  {
    group: 'Composition',
    cards: [
      { id: 'difficultyMix', label: 'Difficulty Mix' },
      { id: 'categoryDonut', label: 'Category Donut' },
      { id: 'topDifficulty', label: 'Top Difficulty' },
      { id: 'alignment', label: 'Alignment' },
      { id: 'momentum', label: 'Momentum' },
      { id: 'quietNudge', label: 'Quiet Nudge' }
    ]
  }
]

const ICON_PREVIEWS = [
  {
    id: 'gradient',
    name: 'Gradient',
    desc: 'Purple to Cyan',
    colors: ['#8b5cf6', '#22d3ee'],
  },
  {
    id: 'ember',
    name: 'Ember',
    desc: 'Orange to Gold',
    colors: ['#f97316', '#facc15'],
  },
]

function Settings({ data, onSave, dataFile, conflicts, onBackupNow, onOpenFolder, onChangeDataFolder, autoSync, onToggleAutoSync }) {
  const [activeTab, setActiveTab] = useState('data')
  const [moveStatus, setMoveStatus] = useState(null) // null | 'choosing' | 'confirming' | 'moving'
  const [pendingFolder, setPendingFolder] = useState(null)
  const [error, setError] = useState('')
  const [iconSwitching, setIconSwitching] = useState(false)

  const settings = data?.settings || {}
  const difficulties = data?.difficulties || []
  const categories = data?.categories || []
  const logs = data?.logs || []
  const activityLogs = data?.activityLogs || []
  const [logFilter, setLogFilter] = useState('all')
  const [activityLogFilter, setActivityLogFilter] = useState('all')

  const filteredLogs = useMemo(() => {
    const sorted = [...logs].reverse() // newest first
    if (logFilter === 'today') {
      const todayStr = new Date().toISOString().slice(0, 10)
      return sorted.filter(l => l.timestamp?.slice(0, 10) === todayStr)
    }
    if (logFilter === 'week') {
      const now = new Date()
      const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000)
      return sorted.filter(l => new Date(l.timestamp) >= weekAgo)
    }
    return sorted
  }, [logs, logFilter])

  // v1.5.0 — the second log stream: activity (audit) logs, newest first.
  // Same All/Today/This-week filter family as the completion logs.
  const filteredActivityLogs = useMemo(() => {
    const sorted = [...activityLogs].reverse() // newest first
    if (activityLogFilter === 'today') {
      const todayStr = new Date().toISOString().slice(0, 10)
      return sorted.filter(l => l.timestamp?.slice(0, 10) === todayStr)
    }
    if (activityLogFilter === 'week') {
      const now = new Date()
      const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000)
      return sorted.filter(l => new Date(l.timestamp) >= weekAgo)
    }
    return sorted
  }, [activityLogs, activityLogFilter])

  const handleSettingChange = (key, value) => {
    // v1.5.0 activity log: a tracked setting changed (theme, scoring,
    // calendar, dashboard visibility, ...)
    onSave(withActivityLog({
      ...data,
      settings: {
        ...settings,
        [key]: value
      },
      meta: { ...data.meta, updatedAt: new Date().toISOString() }
    }, { kind: 'settings-changed', text: key }))
  }

  const handleIconSwitch = async (iconId) => {
    const current = settings.appIcon || 'gradient'
    if (iconId === current || iconSwitching) return
    setIconSwitching(true)
    // Save preference to tracker data IMMEDIATELY (bypass debounce)
    // The window will be destroyed by reloadWithIcon, so a debounced save would never flush
    const updatedData = {
      ...data,
      settings: {
        ...settings,
        appIcon: iconId
      },
      meta: { ...data.meta, updatedAt: new Date().toISOString() }
    }
    // v1.5.0 activity log: icon theme switched (settings change)
    const withLog = withActivityLog(updatedData, { kind: 'settings-changed', text: 'appIcon' })
    try {
      await window.api.saveData(withLog)
    } catch (e) {
      console.error('Failed to save icon preference:', e)
    }
    // Tell main process to swap the window icon
    try {
      if (window.api?.reloadWithIcon) {
        await window.api.reloadWithIcon(iconId)
      }
    } catch (e) {
      console.error('Icon switch failed:', e)
    }
    setIconSwitching(false)
  }

  const handleDifficultyUpdate = (index, field, value) => {
    const updated = [...difficulties]
    updated[index] = { ...updated[index], [field]: value }
    // v1.5.0 activity log: difficulty updated
    onSave(withActivityLog({
      ...data,
      difficulties: updated,
      meta: { ...data.meta, updatedAt: new Date().toISOString() }
    }, { kind: 'difficulty-updated', text: updated[index].label }))
  }

  const handleMoveDifficulty = (index, direction) => {
    const newIndex = index + direction
    if (newIndex < 0 || newIndex >= difficulties.length) return
    
    const updated = [...difficulties]
    const temp = updated[index]
    updated[index] = updated[newIndex]
    updated[newIndex] = temp
    
    // Update order values
    updated.forEach((d, i) => {
      d.order = i
    })
    
    // v1.5.0 activity log: difficulties reordered
    onSave(withActivityLog({
      ...data,
      difficulties: updated,
      meta: { ...data.meta, updatedAt: new Date().toISOString() }
    }, { kind: 'difficulty-updated', text: updated[newIndex].label }))
  }

  const handleAddDifficulty = () => {
    const newDifficulty = {
      id: `diff-${Date.now()}`,
      label: 'New Difficulty',
      score: 1,
      color: '#60a5fa',
      order: difficulties.length,
      active: true
    }
    onSave(withActivityLog({
      ...data,
      difficulties: [...difficulties, newDifficulty],
      meta: { ...data.meta, updatedAt: new Date().toISOString() }
    }, { kind: 'difficulty-added', text: newDifficulty.label }))
  }

  const handleCategoryUpdate = (index, field, value) => {
    const updated = [...categories]
    updated[index] = { ...updated[index], [field]: value }
    // v1.5.0 activity log: category updated (name, color, priority,
    // recurring tasks, ...)
    onSave(withActivityLog({
      ...data,
      categories: updated,
      meta: { ...data.meta, updatedAt: new Date().toISOString() }
    }, { kind: 'category-updated', text: updated[index].name }))
  }

  const handleMoveCategory = (index, direction) => {
    const newIndex = index + direction
    if (newIndex < 0 || newIndex >= categories.length) return
    
    const updated = [...categories]
    const temp = updated[index]
    updated[index] = updated[newIndex]
    updated[newIndex] = temp
    
    // Update order values
    updated.forEach((c, i) => {
      c.order = i
    })
    
    // v1.5.0 activity log: categories reordered
    onSave(withActivityLog({
      ...data,
      categories: updated,
      meta: { ...data.meta, updatedAt: new Date().toISOString() }
    }, { kind: 'category-updated', text: updated[newIndex].name }))
  }

  const handleAddCategory = () => {
    const newCategory = {
      id: `cat-${Date.now()}`,
      name: 'New Category',
      color: '#60a5fa',
      order: categories.length,
      active: true,
      priorityMultiplier: 1
    }
    onSave(withActivityLog({
      ...data,
      categories: [...categories, newCategory],
      meta: { ...data.meta, updatedAt: new Date().toISOString() }
    }, { kind: 'category-created', text: newCategory.name }))
  }

  // --- Recurring tasks (v1.1.0) -------------------------------------------
  // Weekday-scheduled pre-loaded tasks per category (user request
  // 2026-11-17). Every change goes through handleCategoryUpdate so saves
  // behave exactly like the other category fields.
  const handleUpdateRecurringList = (catIndex, updater) => {
    const category = categories[catIndex]
    if (!category) return
    const list = Array.isArray(category.recurringTasks) ? [...category.recurringTasks] : []
    handleCategoryUpdate(catIndex, 'recurringTasks', updater(list))
  }

  const handleAddRecurringTask = (catIndex) => {
    handleUpdateRecurringList(catIndex, list => [
      ...list,
      { id: generateId(), text: '', days: [], active: true }
    ])
  }

  const handleUpdateRecurringTask = (catIndex, rtId, patch) => {
    handleUpdateRecurringList(catIndex, list =>
      list.map(rt => (rt.id === rtId ? { ...rt, ...patch } : rt))
    )
  }

  const handleDeleteRecurringTask = (catIndex, rtId) => {
    handleUpdateRecurringList(catIndex, list => list.filter(rt => rt.id !== rtId))
  }

  const handleToggleRecurringDay = (catIndex, rtId, day) => {
    handleUpdateRecurringList(catIndex, list =>
      list.map(rt => {
        if (rt.id !== rtId) return rt
        const days = Array.isArray(rt.days) ? rt.days : []
        return {
          ...rt,
          days: days.includes(day)
            ? days.filter(d => d !== day)
            : [...days, day].sort((a, b) => a - b)
        }
      })
    )
  }

  const handleChangeFolderClick = async () => {
    setError('')
    setMoveStatus('choosing')
    try {
      const result = await window.api.chooseDataFolder()
      if (result) {
        setPendingFolder(result.folder)
        setMoveStatus('confirming')
      } else {
        setMoveStatus(null)
      }
    } catch (err) {
      setError('Failed to choose folder: ' + (err.message || 'Unknown error'))
      setMoveStatus(null)
    }
  }

  const confirmMove = async () => {
    if (!pendingFolder) return
    setMoveStatus('moving')
    setError('')
    try {
      const result = await onChangeDataFolder(pendingFolder)
      if (result && result.success) {
        setMoveStatus('success')
        setPendingFolder(null)
      }
    } catch (err) {
      setError('Failed to move data: ' + (err.message || 'Unknown error'))
      setMoveStatus(null)
      setPendingFolder(null)
    }
  }

  const cancelMove = () => {
    setMoveStatus(null)
    setPendingFolder(null)
    setError('')
  }

  return (
    <div className="settings-container">
      <h2>Settings</h2>

      <div className="settings-tabs">
        <button 
          className={`tab ${activeTab === 'data' ? 'active' : ''}`}
          onClick={() => setActiveTab('data')}
        >
          Data
        </button>
        <button 
          className={`tab ${activeTab === 'difficulties' ? 'active' : ''}`}
          onClick={() => setActiveTab('difficulties')}
        >
          Difficulties
        </button>
        <button 
          className={`tab ${activeTab === 'categories' ? 'active' : ''}`}
          onClick={() => setActiveTab('categories')}
        >
          Categories
        </button>
        <button 
          className={`tab ${activeTab === 'appearance' ? 'active' : ''}`}
          onClick={() => setActiveTab('appearance')}
        >
          Appearance
        </button>
        <button 
          className={`tab ${activeTab === 'calendar' ? 'active' : ''}`}
          onClick={() => setActiveTab('calendar')}
        >
          Calendar
        </button>
        <button 
          className={`tab ${activeTab === 'scoring' ? 'active' : ''}`}
          onClick={() => setActiveTab('scoring')}
        >
          Scoring
        </button>
        <button 
          className={`tab ${activeTab === 'logs' ? 'active' : ''}`}
          onClick={() => setActiveTab('logs')}
        >
          Logs
        </button>
        <button 
          className={`tab ${activeTab === 'dashboard' ? 'active' : ''}`}
          onClick={() => setActiveTab('dashboard')}
        >
          Dashboard
        </button>
      </div>

      <div className="settings-content scrollable">
        {activeTab === 'data' && (
          <div className="settings-section">
            <h3>Data File</h3>
            <div className="setting-item">
              <label>Current Data Folder</label>
              <div className="file-path">{dataFile ? dataFile.replace(/[\\/][^\\/]+$/, '') : 'Not set'}</div>
            </div>
            <div className="setting-item">
              <label>Data File</label>
              <div className="file-path" style={{ fontSize: '0.85em', opacity: 0.8 }}>{dataFile || 'Not set'}</div>
            </div>
            
            <div className="data-actions">
              <button className="action-btn" onClick={onOpenFolder}>
                Open Data Folder
              </button>
              <button className="action-btn" onClick={onBackupNow}>
                Backup Now
              </button>
              <button 
                className="action-btn" 
                onClick={handleChangeFolderClick}
                disabled={moveStatus === 'moving'}
              >
                {moveStatus === 'moving' ? 'Moving…' : 'Change Data Folder'}
              </button>
            </div>

            {/* Folder picker confirmation dialog */}
            {moveStatus === 'confirming' && pendingFolder && (
              <div className="folder-confirm-dialog">
                <p><strong>Move your data to:</strong></p>
                <div className="file-path">{pendingFolder}</div>
                <p className="setting-note">
                  A backup will be created first. Your <code>tracker.json</code> will be copied to the new folder
                  and the app will switch to using that location.
                </p>
                <div className="data-actions">
                  <button className="action-btn" onClick={confirmMove}>Confirm Move</button>
                  <button className="action-btn" onClick={cancelMove}>Cancel</button>
                </div>
              </div>
            )}

            {/* Success message */}
            {moveStatus === 'success' && (
              <div className="folder-move-success">
                Data moved successfully. The new location will take full effect on the next save.
              </div>
            )}

            {error && <div className="error-message" style={{ marginTop: '8px' }}>{error}</div>}
            
            <div className="setting-item" style={{ marginTop: '16px', flexDirection: 'column', alignItems: 'flex-start', gap: '6px' }}>
              <label className="sync-toggle-label">
                <span>Auto-Sync File Watching</span>
                <label className="toggle-switch">
                  <input
                    type="checkbox"
                    checked={autoSync}
                    onChange={(e) => onToggleAutoSync(e.target.checked)}
                  />
                  <span className="toggle-slider"></span>
                </label>
              </label>
              <p className="setting-note">
                {autoSync
                  ? 'The app watches the data file for external changes and updates automatically. This uses more CPU resources due to polling.'
                  : 'The app does not watch for external changes. Use the refresh button in the navigation bar to fetch updates manually. This saves CPU resources.'}
              </p>
            </div>

            {conflicts && conflicts.length > 0 && (
              <div className="conflict-warning">
                <strong>Conflict Files Detected:</strong>
                <ul>
                  {conflicts.map((conflict, idx) => (
                    <li key={idx}>{conflict}</li>
                  ))}
                </ul>
                <p className="setting-note">
                  Syncthing has created conflict files. Please review them manually to avoid data loss.
                </p>
              </div>
            )}
            
            <p className="setting-note">
              Choose any folder to store your data. If you use Syncthing, pick your synced folder for automatic cross-device sync.
            </p>
          </div>
        )}

        {activeTab === 'difficulties' && (
          <div className="settings-section">
            <h3>Difficulty Levels</h3>
            <p className="setting-note">
              Changing scores will recalculate all historical data.
            </p>
            
            <div className="difficulties-list">
              {difficulties.map((difficulty, index) => (
                <div key={difficulty.id} className="difficulty-item">
                  <input
                    type="text"
                    value={difficulty.label}
                    onChange={(e) => handleDifficultyUpdate(index, 'label', e.target.value)}
                    placeholder="Label"
                  />
                  <input
                    type="number"
                    value={difficulty.score}
                    onChange={(e) => handleDifficultyUpdate(index, 'score', parseFloat(e.target.value))}
                    step="0.1"
                    min="0"
                    style={{ width: '80px' }}
                  />
                  <input
                    type="color"
                    value={difficulty.color}
                    onChange={(e) => handleDifficultyUpdate(index, 'color', e.target.value)}
                  />
                  <div className="reorder-buttons">
                    <button 
                      className="reorder-btn" 
                      onClick={() => handleMoveDifficulty(index, -1)}
                      disabled={index === 0}
                      aria-label="Move up"
                    >
                      ↑
                    </button>
                    <button 
                      className="reorder-btn" 
                      onClick={() => handleMoveDifficulty(index, 1)}
                      disabled={index === difficulties.length - 1}
                      aria-label="Move down"
                    >
                      ↓
                    </button>
                  </div>
                  <label>
                    <input
                      type="checkbox"
                      checked={difficulty.active !== false}
                      onChange={(e) => handleDifficultyUpdate(index, 'active', e.target.checked)}
                    />
                    Active
                  </label>
                </div>
              ))}
              
              <button className="add-btn" onClick={handleAddDifficulty}>
                + Add Difficulty
              </button>
            </div>
          </div>
        )}

        {activeTab === 'categories' && (
          <div className="settings-section">
            <h3>Categories</h3>
            <p className="setting-note">
              Set a priority multiplier per category. Tasks in a category with a 2x multiplier
              earn double points. Default is 1.0 (no change).
            </p>
            
            <div className="categories-list">
              {categories.map((category, index) => (
                <div key={category.id} className="category-block">
                  <div className="category-item">
                  <input
                    type="text"
                    value={category.name}
                    onChange={(e) => handleCategoryUpdate(index, 'name', e.target.value)}
                    placeholder="Name"
                  />
                  <input
                    type="color"
                    value={category.color}
                    onChange={(e) => handleCategoryUpdate(index, 'color', e.target.value)}
                  />
                  <input
                    type="number"
                    value={category.priorityMultiplier ?? 1}
                    onChange={(e) => handleCategoryUpdate(index, 'priorityMultiplier', parseFloat(e.target.value) || 0)}
                    step="0.1"
                    min="0"
                    style={{ width: '70px' }}
                    title="Priority multiplier for scoring (default: 1.0)"
                  />
                  <div className="reorder-buttons">
                    <button 
                      className="reorder-btn" 
                      onClick={() => handleMoveCategory(index, -1)}
                      disabled={index === 0}
                      aria-label="Move up"
                    >
                      ↑
                    </button>
                    <button 
                      className="reorder-btn" 
                      onClick={() => handleMoveCategory(index, 1)}
                      disabled={index === categories.length - 1}
                      aria-label="Move down"
                    >
                      ↓
                    </button>
                  </div>
                  <label>
                    <input
                      type="checkbox"
                      checked={category.active !== false}
                      onChange={(e) => handleCategoryUpdate(index, 'active', e.target.checked)}
                    />
                    Active
                  </label>
                  </div>

                  <div className="category-recurring-panel">
                    <div className="category-recurring-header">
                      <span className="category-recurring-title">Recurring tasks</span>
                      <button
                        className="add-btn"
                        onClick={() => handleAddRecurringTask(index)}
                        title="Add a pre-loaded task for chosen weekdays"
                      >
                        + Add
                      </button>
                    </div>
                    <p className="setting-note">
                      Pre-loaded tasks for this category. On their weekdays each task is added
                      to the board automatically and set as Working On (once per day).
                    </p>
                    {(Array.isArray(category.recurringTasks) ? category.recurringTasks : []).length === 0 && (
                      <p className="category-recurring-empty">No recurring tasks yet.</p>
                    )}
                    {(Array.isArray(category.recurringTasks) ? category.recurringTasks : []).map(rt => (
                      <div key={rt.id} className="recurring-item">
                        <input
                          type="text"
                          className="recurring-text-input"
                          value={rt.text}
                          onChange={(e) => handleUpdateRecurringTask(index, rt.id, { text: e.target.value })}
                          placeholder="Task text (e.g. Morning review)"
                        />
                        <div
                          className="weekday-toggles"
                          role="group"
                          aria-label={`Weekdays for ${rt.text || 'recurring task'}`}
                        >
                          {WEEKDAY_LABELS.map((label, day) => {
                            const days = Array.isArray(rt.days) ? rt.days : []
                            const on = days.includes(day)
                            return (
                              <button
                                key={day}
                                type="button"
                                className={`weekday-toggle ${on ? 'on' : ''}`}
                                onClick={() => handleToggleRecurringDay(index, rt.id, day)}
                                aria-pressed={on}
                                title={WEEKDAY_NAMES[day]}
                                aria-label={`${WEEKDAY_NAMES[day]} ${on ? 'selected' : 'not selected'}`}
                              >
                                {label}
                              </button>
                            )
                          })}
                        </div>
                        <button
                          className="recurring-delete-btn"
                          onClick={() => handleDeleteRecurringTask(index, rt.id)}
                          aria-label={`Delete recurring task ${rt.text || '(untitled)'}`}
                          title="Delete this recurring task"
                        >
                          ✕
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
              
              <button className="add-btn" onClick={handleAddCategory}>
                + Add Category
              </button>
            </div>
          </div>
        )}

        {activeTab === 'appearance' && (
          <div className="settings-section">
            <h3>Appearance</h3>
            
            <div className="setting-item">
              <label>Theme</label>
              <select
                value={settings.theme || 'system'}
                onChange={(e) => handleSettingChange('theme', e.target.value)}
              >
                <option value="system">System</option>
                <option value="light">Light</option>
                <option value="dark">Dark</option>
              </select>
            </div>
            
            <div className="setting-item">
              <label>Multi-Select Modifier</label>
              <select
                value={settings.multiSelectModifier || 'ctrl'}
                onChange={(e) => handleSettingChange('multiSelectModifier', e.target.value)}
              >
                <option value="ctrl">Ctrl (Cmd on macOS)</option>
                <option value="shift">Shift</option>
                <option value="alt">Alt</option>
              </select>
              <p className="setting-note">
                Hold this key while clicking to select multiple items
              </p>
            </div>
            
            <div className="setting-item">
              <label>Consecutive Marker Spacing</label>
              <input
                type="number"
                value={parseInt(settings.consecutiveMarkerMargin) || 150}
                onChange={(e) => handleSettingChange('consecutiveMarkerMargin', `${Math.max(0, parseInt(e.target.value) || 0)}px`)}
                min="0"
                max="500"
                step="10"
                style={{ width: '100px' }}
              />
              <span style={{ marginLeft: '8px', color: 'var(--text-secondary)' }}>px</span>
              <p className="setting-note">
                Space between consecutive category markers on the board (default: 150px)
              </p>
            </div>
            
            <div className="setting-item">
              <label>Flow State Chart Color</label>
              <input
                type="color"
                value={settings.flowStateColor || '#8b5cf6'}
                onChange={(e) => handleSettingChange('flowStateColor', e.target.value)}
                style={{ width: '60px', height: '40px', padding: '2px' }}
              />
              <p className="setting-note">
                Choose the color for the Flow State chart
              </p>
            </div>

            <div className="setting-item">
              <label>App Icon</label>
              <p className="setting-note" style={{ marginBottom: '10px' }}>
                Choose the icon shown in the taskbar and window title.
                The window will briefly refresh to apply the change.
              </p>
              <div className="icon-picker-grid">
                {ICON_PREVIEWS.map((icon) => {
                  const isActive = (settings.appIcon || 'gradient') === icon.id
                  return (
                    <button
                      key={icon.id}
                      className={`icon-picker-card ${isActive ? 'icon-picker-active' : ''}`}
                      onClick={() => handleIconSwitch(icon.id)}
                      disabled={iconSwitching}
                    >
                      <div className="icon-picker-preview" style={{ background: `linear-gradient(135deg, ${icon.colors[0]}, ${icon.colors[1]})` }}>
                        <svg width="40" height="40" viewBox="0 0 256 256" fill="none">
                          <rect x="60" y="150" width="34" height="76" rx="10" fill="white" opacity="0.9"/>
                          <rect x="111" y="108" width="34" height="118" rx="10" fill="white"/>
                          <rect x="162" y="66" width="34" height="160" rx="10" fill="white" opacity="0.85"/>
                        </svg>
                      </div>
                      <div className="icon-picker-label">
                        <span className="icon-picker-name">{icon.name}</span>
                        <span className="icon-picker-desc">{icon.desc}</span>
                      </div>
                      {isActive && <div className="icon-picker-check">&#10003;</div>}
                    </button>
                  )
                })}
              </div>
            </div>
          </div>
        )}

        {activeTab === 'calendar' && (
          <div className="settings-section">
            <h3>Calendar Settings</h3>
            
            <div className="setting-item">
              <label>Week Starts On</label>
              <select
                value={settings.weekStartsOn || 1}
                onChange={(e) => handleSettingChange('weekStartsOn', parseInt(e.target.value))}
              >
                <option value={1}>Monday</option>
                <option value={0}>Sunday</option>
              </select>
            </div>
          </div>
        )}

        {activeTab === 'scoring' && (
          <div className="settings-section">
            <h3>Scoring Settings</h3>
            
            <div className="setting-item">
              <label>Fatigue Bonus Per Task</label>
              <input
                type="number"
                value={settings.fatigueIncrement || 0.10}
                onChange={(e) => handleSettingChange('fatigueIncrement', parseFloat(e.target.value))}
                step="0.01"
                min="0"
                max="1"
              />
              <p className="setting-note">
                Default: 0.10 (10% bonus per additional task)
              </p>
            </div>

            <div className="setting-item">
              <label>Maximum Fatigue Multiplier</label>
              <input
                type="number"
                value={settings.fatigueCap || 3.0}
                onChange={(e) => handleSettingChange('fatigueCap', parseFloat(e.target.value))}
                step="0.1"
                min="1"
                max="10"
              />
              <p className="setting-note">
                Default: 3.0 (maximum 3x score multiplier)
              </p>
            </div>

            <div className="setting-item">
              <label>Heatmap Mode</label>
              <select
                value={settings.heatmapMode || 'score'}
                onChange={(e) => handleSettingChange('heatmapMode', e.target.value)}
              >
                <option value="score">Score</option>
                <option value="count">Task Count</option>
              </select>
            </div>
          </div>
        )}
        {activeTab === 'dashboard' && (
          <div className="settings-section">
            <h3>Dashboard Cards</h3>
            <p className="setting-note">
              Toggle visibility of cards on the Performance Cockpit dashboard.
            </p>
            <div className="dashboard-visibility-groups">
              {DASHBOARD_VIS_GROUPS.map(g => (
                <div key={g.group} className="dash-vis-group">
                  <h4 style={{ margin: '0 0 8px', fontSize: '14px', fontWeight: 600, color: 'var(--text-primary)' }}>{g.group}</h4>
                  {g.cards.map(c => {
                    const dash = settings.dashboard || {}
                    const checked = dash[c.id] !== false
                    return (
                      <label key={c.id} className="dash-vis-item">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => {
                            onSave({
                              ...data,
                              settings: {
                                ...settings,
                                dashboard: { ...settings.dashboard, [c.id]: !checked }
                              },
                              meta: { ...data.meta, updatedAt: new Date().toISOString() }
                            })
                          }}
                        />
                        <span>{c.label}</span>
                      </label>
                    )
                  })}
                </div>
              ))}
            </div>
          </div>
        )}
        {activeTab === 'logs' && (
          <div className="settings-section">
            <div className="logs-header">
              <h3>Completion Logs</h3>
              <div className="logs-actions">
                <select
                  value={logFilter}
                  onChange={(e) => setLogFilter(e.target.value)}
                  className="logs-filter-select"
                >
                  <option value="all">All</option>
                  <option value="today">Today</option>
                  <option value="week">This Week</option>
                </select>
                <button
                  className="action-btn"
                  onClick={() => {
                    if (window.confirm('Clear all completion logs? This cannot be undone.')) {
                      // v1.5.0 activity log: completion logs cleared
                      onSave(withActivityLog({
                        ...data,
                        logs: [],
                        meta: { ...data.meta, updatedAt: new Date().toISOString() }
                      }, { kind: 'logs-cleared', text: null }))
                    }
                  }}
                  disabled={logs.length === 0}
                >
                  Clear Logs
                </button>
              </div>
            </div>

            <p className="setting-note">
              Each task completion is logged with its full score calculation. Logs are capped at 20 entries.
            </p>

            {filteredLogs.length === 0 ? (
              <div className="logs-empty">No completions logged yet.</div>
            ) : (
              <div className="logs-list">
                {filteredLogs.map(log => (
                  <div key={log.id} className="log-entry">
                    <div className="log-top-row">
                      <span className="log-task-text">{log.taskText}</span>
                      <span className="log-final-score">{log.finalScore} pts</span>
                    </div>
                    <div className="log-meta-row">
                      <span className="log-time">
                        {new Date(log.timestamp).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}{' '}
                        {new Date(log.timestamp).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}
                      </span>
                      <span
                        className="log-difficulty-chip"
                        style={{
                          backgroundColor: log.difficultyColor + '22',
                          color: log.difficultyColor,
                          borderColor: log.difficultyColor
                        }}
                      >
                        {log.difficultyLabel}
                      </span>
                      {log.categoryName && (
                        <span
                          className="log-category-chip"
                          style={{
                            backgroundColor: log.categoryColor + '22',
                            color: log.categoryColor,
                            borderColor: log.categoryColor
                          }}
                        >
                          {log.categoryName}
                        </span>
                      )}
                    </div>
                    <div className="log-formula-row">
                      <code className="log-formula">
                        {log.basePoints} (base)
                        {log.fatigueMultiplier !== 1 ? ` × ${log.fatigueMultiplier.toFixed(2)} (fatigue)` : ''}
                        {log.priorityMultiplier !== 1 ? ` × ${log.priorityMultiplier.toFixed(1)} (priority)` : ''}
                        {' = '}
                        <strong>{log.finalScore}</strong>
                      </code>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* v1.5.0 — the second log stream: activity (audit) logs.
                User request 2026-12-02: "i would like to see other things
                like the tasks added ... also any other actions done except
                the completed tasks ... have a max of 70 tracked logs of this
                kind." Every mutating action lands here with a kind chip; the
                70-entry window (core ACTIVITY_LOG_KEEP) drops the oldest. */}
            <div className="activity-logs-section">
              <div className="logs-header">
                <h3>
                  Activity Log
                  <span className="activity-log-count-chip">{activityLogs.length} / 70</span>
                </h3>
                <div className="logs-actions">
                  <select
                    value={activityLogFilter}
                    onChange={(e) => setActivityLogFilter(e.target.value)}
                    className="logs-filter-select"
                  >
                    <option value="all">All</option>
                    <option value="today">Today</option>
                    <option value="week">This Week</option>
                  </select>
                  <button
                    className="action-btn"
                    onClick={() => {
                      if (window.confirm('Clear the activity log? This cannot be undone.')) {
                        onSave(withActivityLog({
                          ...data,
                          activityLogs: [],
                          meta: { ...data.meta, updatedAt: new Date().toISOString() }
                        }, { kind: 'activity-logs-cleared', text: null }))
                      }
                    }}
                    disabled={activityLogs.length === 0}
                  >
                    Clear Activity Log
                  </button>
                </div>
              </div>

              <p className="setting-note">
                Everything tracked except completions: tasks added, deleted or edited, markers, categories,
                difficulties, settings, Working On, deadlines, threads, Randomizer picks, backups and data
                folder moves. Capped at 70 entries — the oldest are dropped.
              </p>

              {filteredActivityLogs.length === 0 ? (
                <div className="logs-empty">No activity logged yet.</div>
              ) : (
                <div className="logs-list">
                  {filteredActivityLogs.map(entry => (
                    <div key={entry.id} className="activity-log-entry">
                      <span className="activity-log-time">
                        {new Date(entry.timestamp).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}{' '}
                        {new Date(entry.timestamp).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}
                      </span>
                      <span className="activity-log-kind-chip">
                        {ACTIVITY_KINDS[entry.kind] || entry.kind}
                      </span>
                      {entry.text && (
                        <span className="activity-log-text" title={entry.text}>{entry.text}</span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

export default Settings
