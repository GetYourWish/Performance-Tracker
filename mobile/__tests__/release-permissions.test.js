// Unit tests for mobile/plugins/with-release-permissions.js
//
// The plugin answers the user's question "why does the app have network
// access permissions?": the Expo bare template + our own Expo modules ship
// a permission set this fully-offline app never uses. v1.7.0 (user request
// 2026-12-03: "android app has odd perms and network access … fix that"):
// the strip overlay applies to EVERY installable variant — release AND the
// debug APKs the user installs — so no shipped build can even open a socket.

const fs = require('fs')
const os = require('os')
const path = require('path')
const {
  composeVariantManifest,
  composeReleaseManifest,
  patchVariantManifest,
  ensureReleaseManifest,
  RELEASE_PERMISSIONS_TO_STRIP,
  VARIANTS,
  TAG
} = require('../plugins/with-release-permissions')

describe('with-release-permissions plugin', () => {
  describe('composeVariantManifest', () => {
    const manifest = composeVariantManifest(RELEASE_PERMISSIONS_TO_STRIP, false)

    test('strips exactly the eight unused/network permissions', () => {
      expect(RELEASE_PERMISSIONS_TO_STRIP).toEqual([
        'android.permission.INTERNET',
        'android.permission.ACCESS_NETWORK_STATE',
        'android.permission.SYSTEM_ALERT_WINDOW',
        'android.permission.VIBRATE',
        'android.permission.READ_EXTERNAL_STORAGE',
        'android.permission.WRITE_EXTERNAL_STORAGE',
        'android.permission.RECORD_AUDIO',
        'android.permission.MODIFY_AUDIO_SETTINGS'
      ])
    })

    test('every stripped permission uses tools:node="remove"', () => {
      for (const p of RELEASE_PERMISSIONS_TO_STRIP) {
        expect(manifest).toContain(
          '<uses-permission android:name="' + p + '" tools:node="remove"/>'
        )
      }
    })

    test('declares both namespaces the merger needs', () => {
      expect(manifest).toContain('xmlns:android="http://schemas.android.com/apk/res/android"')
      expect(manifest).toContain('xmlns:tools="http://schemas.android.com/tools"')
    })

    test('is a complete, single-root manifest document', () => {
      expect(manifest.trim().endsWith('</manifest>')).toBe(true)
      // one root element: exactly one <manifest ...> open and one close
      expect(manifest.split('<manifest').length - 1).toBe(1)
      expect(manifest.split('</manifest>').length - 1).toBe(1)
      // no stray uses-permission WITHOUT the removal directive
      const permissisonLines = manifest.split('\n').filter(l => l.includes('uses-permission'))
      for (const line of permissisonLines) {
        expect(line).toContain('tools:node="remove"')
      }
    })

    test('never removes the androidx dynamic-receiver marker permission', () => {
      // injected by androidx-core at build time; cannot (and must not) be
      // opted out of from the app side
      expect(manifest).not.toContain('DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION')
    })

    test('never removes the permissions expo-notifications NEEDS', () => {
      // deadline reminders: posting on Android 13+ + re-registering after boot
      expect(manifest).not.toContain('POST_NOTIFICATIONS')
      expect(manifest).not.toContain('RECEIVE_BOOT_COMPLETED')
    })

    test('legacy composeReleaseManifest alias behaves identically', () => {
      const legacy = composeReleaseManifest(RELEASE_PERMISSIONS_TO_STRIP)
      expect(legacy).toContain('tools:node="remove"')
      expect(legacy.trim().endsWith('</manifest>')).toBe(true)
    })
  })

  describe('patchVariantManifest (merging into an existing file)', () => {
    test('null/empty contents produce a fresh overlay', () => {
      for (const contents of [null, undefined, '', '   \n  ']) {
        const fresh = patchVariantManifest(contents, RELEASE_PERMISSIONS_TO_STRIP, true)
        expect(fresh).toContain('tools:node="remove"')
        expect(fresh.trim().endsWith('</manifest>')).toBe(true)
      }
    })

    test('adds xmlns:tools to an existing manifest root that lacks it', () => {
      const existing = '<manifest xmlns:android="http://schemas.android.com/apk/res/android">\n</manifest>'
      const patched = patchVariantManifest(existing, RELEASE_PERMISSIONS_TO_STRIP, true)
      expect(patched).toContain('xmlns:tools="http://schemas.android.com/tools"')
      expect(patched).toContain('android.permission.INTERNET" tools:node="remove"')
      // the root element is still a single well-formed manifest
      expect(patched.split('<manifest').length - 1).toBe(1)
    })

    test('upgrades a plain permission declaration to a removal', () => {
      const existing =
        '<manifest xmlns:android="http://schemas.android.com/apk/res/android" xmlns:tools="http://schemas.android.com/tools">\n' +
        '    <uses-permission android:name="android.permission.INTERNET"/>\n' +
        '</manifest>'
      const patched = patchVariantManifest(existing, RELEASE_PERMISSIONS_TO_STRIP, false)
      expect(patched).toContain(
        '<uses-permission android:name="android.permission.INTERNET" tools:node="remove"/>'
      )
      expect(patched).not.toMatch(
        /<uses-permission android:name="android.permission.INTERNET"\s*\/>/
      )
    })

    test('preserves existing application settings (Expo template debug case)', () => {
      const existing =
        '<manifest xmlns:android="http://schemas.android.com/apk/res/android" xmlns:tools="http://schemas.android.com/tools">\n' +
        '    <application android:usesCleartextTraffic="true" tools:targetApi="34"/>\n' +
        '</manifest>'
      const patched = patchVariantManifest(existing, RELEASE_PERMISSIONS_TO_STRIP, true)
      // the template's own application element survives untouched
      expect(patched).toContain('android:usesCleartextTraffic="true"')
      // and every permission gained a removal line
      for (const p of RELEASE_PERMISSIONS_TO_STRIP) {
        expect(patched).toContain('"' + p + '" tools:node="remove"')
      }
    })

    test('is idempotent — patching twice changes nothing', () => {
      const existing =
        '<manifest xmlns:android="http://schemas.android.com/apk/res/android" xmlns:tools="http://schemas.android.com/tools">\n' +
        '    <application android:usesCleartextTraffic="true" tools:targetApi="34"/>\n' +
        '</manifest>'
      const once = patchVariantManifest(existing, RELEASE_PERMISSIONS_TO_STRIP, true)
      const twice = patchVariantManifest(once, RELEASE_PERMISSIONS_TO_STRIP, true)
      expect(twice).toBe(once)
    })
  })

  describe('ensureReleaseManifest (both variants)', () => {
    let tmpDir
    beforeEach(() => {
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pt-release-perms-'))
    })
    afterEach(() => {
      fs.rmSync(tmpDir, { recursive: true, force: true })
    })

    test('writes the overlay into release AND debug variant dirs', () => {
      const releasePath = ensureReleaseManifest(tmpDir)
      expect(releasePath).toBe(path.join(tmpDir, 'app', 'src', 'release', 'AndroidManifest.xml'))
      const debugPath = path.join(tmpDir, 'app', 'src', 'debug', 'AndroidManifest.xml')
      for (const p of [releasePath, debugPath]) {
        const contents = fs.readFileSync(p, 'utf8')
        expect(contents).toContain('android.permission.INTERNET" tools:node="remove')
        expect(contents).toContain('android.permission.MODIFY_AUDIO_SETTINGS" tools:node="remove')
        expect(contents.startsWith('<!-- ' + TAG)).toBe(true)
      }
    })

    test('is idempotent — rewriting produces identical contents', () => {
      ensureReleaseManifest(tmpDir)
      const paths = VARIANTS.map(v =>
        path.join(tmpDir, 'app', 'src', v, 'AndroidManifest.xml')
      )
      const first = paths.map(p => fs.readFileSync(p, 'utf8'))
      ensureReleaseManifest(tmpDir)
      const second = paths.map(p => fs.readFileSync(p, 'utf8'))
      expect(second).toEqual(first)
    })

    test('merges into an existing debug manifest without destroying it', () => {
      const debugDir = path.join(tmpDir, 'app', 'src', 'debug')
      fs.mkdirSync(debugDir, { recursive: true })
      const debugManifest = path.join(debugDir, 'AndroidManifest.xml')
      fs.writeFileSync(
        debugManifest,
        '<manifest xmlns:android="http://schemas.android.com/apk/res/android" xmlns:tools="http://schemas.android.com/tools">\n' +
          '    <application android:usesCleartextTraffic="true" tools:targetApi="34"/>\n' +
          '</manifest>\n'
      )
      ensureReleaseManifest(tmpDir)
      const contents = fs.readFileSync(debugManifest, 'utf8')
      expect(contents).toContain('android:usesCleartextTraffic="true"')
      expect(contents).toContain('android.permission.INTERNET" tools:node="remove"')
      expect(contents.trim().endsWith('</manifest>')).toBe(true)
    })

    test('never touches the main manifest', () => {
      const mainDir = path.join(tmpDir, 'app', 'src', 'main')
      fs.mkdirSync(mainDir, { recursive: true })
      const mainManifest = path.join(mainDir, 'AndroidManifest.xml')
      fs.writeFileSync(mainManifest, '<manifest>MAIN</manifest>')

      ensureReleaseManifest(tmpDir)

      expect(fs.readFileSync(mainManifest, 'utf8')).toBe('<manifest>MAIN</manifest>')
    })
  })
})
