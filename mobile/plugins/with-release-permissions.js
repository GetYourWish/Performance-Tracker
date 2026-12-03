/**
 * Local Expo config plugin: strip every network/unused permission from EVERY
 * installable Android build — release AND debug (v1.7.0).
 *
 * Why (user-reported 2026-09-17): "why does the app have network access
 * permissions? we did not build an app that requires the internet at all —
 * the tracker.json file is synced between devices by OTHER software
 * (Syncthing); the app itself only reads and writes it locally."
 *
 * Why BOTH variants now (user-reported 2026-12-03, v1.7.0): "android app has
 * odd perms and network access, look thoroughly into it and fix that." The
 * user installs DEBUG APKs (see with-standalone-release.js history), and the
 * debug variant still carried the template permission set — including
 * INTERNET. Since with-standalone-release embeds the JS bundle in EVERY
 * variant (debuggableVariants = []), debug builds are as standalone as
 * release builds and need no Metro/dev-server connectivity either. The
 * AGENT.md offline rule makes it explicit: no ports, no network, nothing.
 *
 * He is right on every count. The permissions that pile up in the merged
 * manifest come from the Expo bare template + our own Expo modules:
 *
 *   INTERNET                — app template + expo-file-system manifest; no
 *                             network code exists; the bundle is embedded;
 *                             nothing is ever fetched
 *   ACCESS_NETWORK_STATE    — RN template baggage; nothing reads link state
 *   SYSTEM_ALERT_WINDOW     — RN dev-overlay tooling; nothing draws overlays
 *   VIBRATE                 — nothing uses the Vibrator API (notification
 *                             channels vibrate on their own)
 *   READ_EXTERNAL_STORAGE   — SAF needs NO storage permissions at all
 *   WRITE_EXTERNAL_STORAGE  — (same; on Android <= 12 these two would even
 *                             show up as "storage" permission grants)
 *   RECORD_AUDIO            — expo-audio runtime request for RECORDING;
 *                             we only play a bundled chime, never record
 *   MODIFY_AUDIO_SETTINGS   — declared by expo-audio's own manifest; pure
 *                             playback never touches global audio settings
 *
 * All eight are pure baggage for this app. With INTERNET and
 * ACCESS_NETWORK_STATE stripped, Android cannot open a socket at all — the
 * OS enforces the offline rule for us.
 *
 * How: a variant-manifest overlay with `tools:node="remove"` on each
 * permission, written into BOTH
 *   android/app/src/release/AndroidManifest.xml
 *   android/app/src/debug/AndroidManifest.xml
 * The Android manifest merger applies variant source sets only to that
 * variant, so the merged manifest of each shipped variant keeps NONE of the
 * eight. When a variant manifest already exists (the Expo template ships a
 * debug one), the removal lines are MERGED into it — the existing content
 * is preserved.
 *
 * Deliberately NOT removed:
 *   POST_NOTIFICATIONS, RECEIVE_BOOT_COMPLETED — required by
 *     expo-notifications for deadline reminders (Android 13+ posting + re-
 *     registering scheduled notifications after a reboot). Functional.
 *   the <app-package>.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION entry that
 *     shows up in permission inspector apps. It is INJECTED by androidx-core
 *     when a library registers a runtime broadcast receiver with
 *     RECEIVER_NOT_EXPORTED (required on API 33+; RN/expo do this at
 *     startup). It is a self-defined, signature-level marker that grants
 *     this app nothing and other apps nothing — removing it can crash
 *     receiver registration. It is not a permission the app "requests";
 *     there is no way to opt out.
 *
 * Trade-off (accepted, documented): stripping INTERNET from the debug
 * variant means `expo start`/Metro on-device workflows no longer function —
 * every variant is standalone-bundled by design, so nothing here needs it.
 *
 * Idempotent: the overlay is fully rewritten on every prebuild (prebuild
 * --clean regenerates android/ from the template anyway).
 */
const { withDangerousMod } = require('@expo/config-plugins');
const fs = require('fs');
const path = require('path');

const TAG = '[with-release-permissions]';

// Every permission stripped from EVERY shipped variant. Order is kept
// stable so the generated file (and its unit-test golden assertions)
// never churn.
const RELEASE_PERMISSIONS_TO_STRIP = [
  'android.permission.INTERNET',
  'android.permission.ACCESS_NETWORK_STATE',
  'android.permission.SYSTEM_ALERT_WINDOW',
  'android.permission.VIBRATE',
  'android.permission.READ_EXTERNAL_STORAGE',
  'android.permission.WRITE_EXTERNAL_STORAGE',
  'android.permission.RECORD_AUDIO',
  'android.permission.MODIFY_AUDIO_SETTINGS'
];

// Both installable variants get the strip overlay (release + debug — the
// user installs both, and the offline rule is variant-blind).
const VARIANTS = ['release', 'debug'];

/**
 * Compose a fresh variant AndroidManifest.xml contents. Pure string
 * function so it can be unit-tested without running a manifest merge.
 * (Historically composeReleaseManifest — kept exported under the old name
 * for callers/tests; identical behavior.)
 */
function composeVariantManifest(permissions, forDebug) {
  const lines = [
    '<!-- ' + TAG + ' (mobile/plugins/with-release-permissions.js) -->',
    '<!-- Variant overlay: applies to ' + (forDebug ? 'DEBUG' : 'RELEASE') + ' builds only.',
    '     tools:node="remove" strips each permission from the merged manifest',
    '     of this variant. v1.7.0: applied to EVERY installable variant —',
    '     the app is fully offline; tracker.json is synced by SEPARATE',
    '     software (Syncthing) and is read/written locally through SAF. -->',
    '<manifest xmlns:android="http://schemas.android.com/apk/res/android"',
    '    xmlns:tools="http://schemas.android.com/tools">',
    '',
    '    <!-- This app is completely offline: no ports, no listeners, no',
    '         sending or receiving of any data. None of the permissions',
    '         below are used by this build. -->'
  ];
  for (const p of permissions) {
    lines.push('    <uses-permission android:name="' + p + '" tools:node="remove"/>');
  }
  lines.push('</manifest>');
  return lines.join('\n') + '\n';
}

// Backwards-compatible alias (the pre-v1.7.0 export name).
function composeReleaseManifest(permissions) {
  return composeVariantManifest(permissions, false);
}

/**
 * Merge the permission-removal lines into an EXISTING variant manifest
 * (the Expo template ships a debug one with application settings we must
 * not clobber). Pure string function:
 *   contents == null / empty -> a fresh overlay file (composeVariantManifest)
 *   otherwise -> ensure xmlns:tools on the root element, then ensure every
 *                permission carries a tools:node="remove" declaration:
 *                - already removed      -> untouched
 *                - plain declaration    -> rewritten as a removal
 *                - absent               -> inserted before </manifest>
 * Returns the new contents.
 */
function patchVariantManifest(contents, permissions, forDebug) {
  if (contents == null || contents.trim() === '') {
    return composeVariantManifest(permissions, forDebug);
  }
  let next = contents;

  // 1. make sure the root <manifest ...> declares the tools namespace the
  //    removal directive needs (the template debug manifest may not).
  const openEnd = next.indexOf('>');
  const openTag = openEnd === -1 ? null : next.slice(0, openEnd + 1);
  if (openTag && openTag.startsWith('<manifest')) {
    let patched = openTag;
    if (!/xmlns:tools=/.test(patched)) {
      patched = patched.replace(/\s*$/, ' xmlns:tools="http://schemas.android.com/tools">');
    }
    if (!/xmlns:android=/.test(patched)) {
      patched = patched.replace(/\s*>$/, ' xmlns:android="http://schemas.android.com/apk/res/android">');
    }
    next = patched + next.slice(openEnd + 1);
  }

  // 2. one removal declaration per permission.
  for (const p of permissions) {
    const removeLine = '<uses-permission android:name="' + p + '" tools:node="remove"/>';
    if (next.includes('"' + p + '"')) {
      // upgrade any existing plain declaration of this permission to a
      // removal; leave already-removing lines alone
      const plainRe = new RegExp('<uses-permission\\s+android:name="' + p + '"\\s*/>');
      if (plainRe.test(next)) {
        next = next.replace(plainRe, removeLine);
      }
    } else if (next.includes('</manifest>')) {
      next = next.replace('</manifest>', '    ' + removeLine + '\n</manifest>');
    } else {
      // malformed file without a closing tag — do not guess; append nothing
    }
  }
  return next;
}

/**
 * Ensure android/app/src/<variant>/AndroidManifest.xml exists with the
 * removal overlay for BOTH variants. Returns the release manifest path.
 */
function ensureReleaseManifest(androidProjectDir) {
  for (const variant of VARIANTS) {
    const variantDir = path.join(androidProjectDir, 'app', 'src', variant);
    const manifestPath = path.join(variantDir, 'AndroidManifest.xml');
    fs.mkdirSync(variantDir, { recursive: true });
    const existing = fs.existsSync(manifestPath)
      ? fs.readFileSync(manifestPath, 'utf8')
      : null;
    const contents = patchVariantManifest(existing, RELEASE_PERMISSIONS_TO_STRIP, variant === 'debug');
    fs.writeFileSync(manifestPath, contents, 'utf8');
  }
  return path.join(androidProjectDir, 'app', 'src', 'release', 'AndroidManifest.xml');
}

const withReleasePermissions = config => {
  return withDangerousMod(config, [
    'android',
    async config => {
      // same path resolution the sibling plugins use (platformProjectPath is
      // not populated for every mod invocation)
      const androidRoot = path.join(config.modRequest.projectRoot, 'android')
      if (!fs.existsSync(androidRoot)) {
        console.warn(TAG + ': android/ project not found — skipping (unexpected).')
        return config
      }
      ensureReleaseManifest(androidRoot)
      console.log(
        TAG + ': variant manifest overlays written (release + debug — ' +
          RELEASE_PERMISSIONS_TO_STRIP.length +
          ' permissions stripped from every installable build): ' +
          path.join(androidRoot, 'app', 'src', 'release', 'AndroidManifest.xml') + ' + ' +
          path.join(androidRoot, 'app', 'src', 'debug', 'AndroidManifest.xml')
      )
      return config
    }
  ])
}

module.exports = withReleasePermissions
module.exports.withReleasePermissions = withReleasePermissions
module.exports.composeVariantManifest = composeVariantManifest
module.exports.composeReleaseManifest = composeReleaseManifest
module.exports.patchVariantManifest = patchVariantManifest
module.exports.ensureReleaseManifest = ensureReleaseManifest
module.exports.RELEASE_PERMISSIONS_TO_STRIP = RELEASE_PERMISSIONS_TO_STRIP
module.exports.VARIANTS = VARIANTS
module.exports.TAG = TAG
