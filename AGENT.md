# AGENT.md — rules for every change to this repository

Performance Tracker ships as TWO apps over ONE shared `tracker.json`:

- `desktop/` — Electron + React (Windows)
- `mobile/` — Expo / React Native (Android)

The desktop app and the Android app both read and write the SAME data file
(usually carried between devices with Syncthing). When one app gains or
changes data behavior and the other does not, the two writers diverge and a
stale app can then mangle or refuse the fresh file (unknown fields dropped,
schema gates tripping, backup rotation disagreeing). **A half-applied change
is not a smaller change — it is a data-integrity bug.**

## The rule

**Every functional change is made in BOTH the desktop and the Android app
unless the user explicitly says it applies to one platform only.**

- "Functionality" = anything observable in the data file (`tracker.json`),
  in the shared core (`packages/core`), or in what the user can do with the
  app: scoring, logs, backups, tasks, markers, categories, difficulties,
  settings, completion rewards, reminders, repair/recovery behavior.
- If a request changes `packages/core`, apply the new behavior through
  **both** clients on the next write and in their healing paths.
- If a request adds a UI feature (popup, log view, sound, animation), port
  it to both UIs in the same change set.

## Allowed platform differences

Implementation details MAY differ between platforms when the platform forces
it — but the observable functionality and the resulting `tracker.json` MUST
be identical:

- Android keeps its rolling backups in the app-private `.backups/`
  directory instead of a sibling `Tracker Backups/` folder next to
  `tracker.json`, because the Storage Access Framework cannot create
  sibling folders in the user-picked sync folder (and backup churn must
  not be synced to every peer). Same cap (30), same date-numbered naming,
  same rotation rule, same "backup before every real change" behavior.
- UI toolkits obviously differ (React DOM vs React Native); visual styles
  should track each other, pixel-identical output is not required.
- Notification/deadline plumbing differs (Electron toasts vs Android
  notification channels) where the OS provides no shared primitive.

When in doubt: implement it on both platforms, or ask the user before
shipping it on one.

## Definition of done for any change

1. Both apps updated (or a written, user-approved platform exception).
2. `npm run test` (core + desktop) and `npm run test:core:rn` (mobile) pass.
3. `npm run lint` passes.
4. The commit message states explicitly which platforms changed and which
   were intentionally left untouched (and why).
5. Shared golden fixtures / schema docs regenerated when core data shape
   changes (both Node/Vitest and jest-expo/Hermes must agree).
