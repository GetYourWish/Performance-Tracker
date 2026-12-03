// completion-sound.test.js — the v1.7.0 Android no-sound fix contract.
//
// The user reported "no sound is played on the android app when clicking on
// nice". Root cause (expo/expo#34555): in Android release builds the raw
// require() asset module handed to createAudioPlayer resolves to a malformed
// "/file:/data/…" path and the native player dies silently. The fix resolves
// the bundled WAV through expo-asset FIRST and passes the raw absolute
// localUri path.
//
// This file exercises the REAL module with expo-audio/expo-asset stubs, so
// the lazy-require + graceful-degradation contract is actually executed
// (the celebration tests mock the module away entirely).

// expo-audio present but WITHOUT createAudioPlayer (old/partial installs):
// everything degrades to silence, nothing throws.
jest.mock('expo-audio', () => ({}))

// expo-asset present but broken (Asset undefined): resolveChimeSource must
// swallow the failure and fall back to the raw module id, never throw.
jest.mock('expo-asset', () => ({}))

const {
  prepareCompletionSound,
  playCompletionSound,
  releaseCompletionSound
} = require('../src/completionSound.js')

describe('completionSound degradation contract (v1.7.0)', () => {
  test('prepare resolves false without expo-audio APIs — silently', async () => {
    await expect(prepareCompletionSound()).resolves.toBe(false)
  })

  test('play returns false and never throws without a warmed player', () => {
    expect(playCompletionSound()).toBe(false)
  })

  test('release is a safe no-op without a player', () => {
    expect(() => releaseCompletionSound()).not.toThrow()
  })

  test('repeated prepare/play/release cycles stay silent and clean (no hoard)', async () => {
    for (let i = 0; i < 3; i++) {
      await expect(prepareCompletionSound()).resolves.toBe(false)
      expect(playCompletionSound()).toBe(false)
      expect(() => releaseCompletionSound()).not.toThrow()
    }
  })
})

describe('completionSound resolveChimeSource contract (the #34555 workaround)', () => {
  test('uses the expo-asset localUri with the file:// scheme stripped on Android release', async () => {
    jest.resetModules()

    const mockCalls = []
    jest.mock('expo-asset', () => ({
      Asset: {
        fromModule: mod => {
          mockCalls.push(['fromModule', mod])
          return {
            downloaded: false,
            downloadAsync: async () => {
              mockCalls.push(['downloadAsync'])
            },
            localUri: 'file:///data/user/0/app/files/.expo-internal/chime.wav',
            uri: 'file:///data/user/0/app/files/.expo-internal/chime.wav'
          }
        }
      }
    }))
    jest.mock('expo-audio', () => ({
      setAudioModeAsync: async () => {},
      createAudioPlayer: source => {
        mockCalls.push(['createAudioPlayer', source])
        return {
          volume: 1,
          seekTo: () => {},
          play: () => {}
        }
      }
    }))

    // a stand-in for the require()d wav module id
    jest.mock('../assets/completion-chime.wav', () => 42, { virtual: true })

    const sound = require('../src/completionSound.js')
    await expect(sound.prepareCompletionSound()).resolves.toBe(true)

    // the player was created with the RAW absolute path (no "file://"), the
    // exact workaround documented in expo#34555 — NOT the raw module id
    expect(mockCalls[0][0]).toBe('fromModule')
    expect(mockCalls[1][0]).toBe('downloadAsync')
    const created = mockCalls.find(c => c[0] === 'createAudioPlayer')
    expect(created[1]).toEqual({
      uri: '/data/user/0/app/files/.expo-internal/chime.wav'
    })

    // and playback works against that player
    expect(sound.playCompletionSound()).toBe(true)
    sound.releaseCompletionSound()
  })

  test('falls back to the raw module id when the asset cannot be resolved', async () => {
    jest.resetModules()

    // expo-asset broken → resolveChimeSource catches and falls back
    jest.mock('expo-asset', () => ({
      Asset: {
        fromModule: () => {
          throw new Error('asset registry unavailable')
        }
      }
    }))
    jest.mock('expo-audio', () => ({
      setAudioModeAsync: async () => {},
      createAudioPlayer: source => ({ play: () => {}, seekTo: () => {} })
    }))
    jest.mock('../assets/completion-chime.wav', () => 42, { virtual: true })

    const sound = require('../src/completionSound.js')
    await expect(sound.prepareCompletionSound()).resolves.toBe(true)
    expect(sound.playCompletionSound()).toBe(true)
    sound.releaseCompletionSound()
  })
})
