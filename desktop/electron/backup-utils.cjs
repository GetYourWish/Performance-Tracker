// backup-utils.cjs — PURE backup rotation rules, extracted from main.cjs so
// they can be unit-tested without booting Electron.
//
// User requests:
//   2026-11-17 — "make the app leave back up each time. whenever we reach 30
//   backups it deletes the oldest one automatically. the folder location
//   thing is important here to not make mistakes, must delete carefuly"
//   2026-12-02 — "create a Tracker Backups folder right next to the
//   tracker.json file where you keep the backups, max back ups is 30 ...
//   make the backups date numbered so that the app knows which is older and
//   which is new, never delete the newest backups." A backup is now left
//   after EVERY real data change (not just app start), the folder is named
//   "Tracker Backups" and lives next to tracker.json, and the file names
//   stay ISO-timestamp-numbered (lexicographic sort = chronological order,
//   so the app always knows which is older and which is newer).
//
// The rotation window, the folder name and the EXACT file-name pattern live
// here; main.cjs adds the filesystem paranoia (resolve the backup dir from
// the CURRENT data file, lstat every candidate, never follow anything out
// of the dir).

// The folder every backup is written to — created next to tracker.json
// (v1.5.0; the legacy hidden folder was ".backups").
const BACKUP_DIR_NAME = 'Tracker Backups'

// Rotation window: keep the newest 30 backups.
const BACKUP_KEEP = 30

// A backup file name is EXACTLY
//   tracker-<ISO-timestamp-with-:-and-.-replaced-by-->.json
// e.g. tracker-2026-12-02T09-00-00-000Z.json
// The date-numbered timestamp makes lexicographic sort chronological, so
// the rotation logic (and the user) can always tell older from newer.
// The rotation deleter refuses EVERYTHING that does not match this shape.
const BACKUP_NAME_RE = /^tracker-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z\.json$/

function isBackupFileName(name) {
  return BACKUP_NAME_RE.test(name)
}

// Of the backup-named entries (sorted lexicographically = chronologically
// for this timestamp scheme), return the ones to delete so only the newest
// `keep` survive. Non-matching names are never returned.
function selectBackupsToDelete(names, keep = BACKUP_KEEP) {
  const list = (Array.isArray(names) ? names : []).filter(isBackupFileName).sort()
  return list.length > keep ? list.slice(0, list.length - keep) : []
}

module.exports = {
  BACKUP_DIR_NAME,
  BACKUP_KEEP,
  BACKUP_NAME_RE,
  isBackupFileName,
  selectBackupsToDelete
}
