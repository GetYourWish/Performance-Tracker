// v1.7.0-features.test.js — the user-requested behaviors from 2026-12-03
// round #2 (mobile parity with desktop v1.7.0, per the AGENT.md rules):
//
//   V1  the contribution bar has NO pointer notches anymore; the main
//       line is a vibrant gradient (a LinearGradient child)
//   O1  NO dim/scrim behind the card; after the "Nice!" tap there is NO
//       Modal at all — only a non-blocking (pointerEvents="none")
//       absolute View carrying the confetti, so the app stays fully
//       interactive while the storm flies
//   S1  the chime is issued by the tap handler itself (never at animation
//       end)
//   OFF the offline rule: the variant strip overlays remove the network
//       permissions from BOTH shipped variants (release-permissions.test.js
//       covers the plugin; this file covers the sound plumbing contract)

import React from 'react'
import TestRenderer, { act } from 'react-test-renderer'
import { Modal, View } from 'react-native'
import { CompletionCelebration } from '../src/components/CompletionCelebration.js'
import { FilledButton } from '../src/components/ui.js'
import { buildTheme } from '../src/theme.js'

jest.mock('expo-linear-gradient', () => ({
  // a pure JS stub: we only assert on the PROPS the real gradient gets
  LinearGradient: function LinearGradient() {
    return null
  }
}))

// The chime module is fully mocked: the assertions are about WHEN it is
// called (the "Nice!" tap), never about audio hardware.
jest.mock('../src/completionSound.js', () => ({
  prepareCompletionSound: jest.fn(async () => false),
  playCompletionSound: jest.fn(() => false),
  releaseCompletionSound: jest.fn()
}))

import { playCompletionSound } from '../src/completionSound.js'

const theme = buildTheme('dark', 'dark')

const payload = {
  categoryName: 'Health',
  finalScore: 15,
  dayBefore: 45,
  dayAfter: 60,
  difficultyValue: 5,
  difficultyMin: 1,
  difficultyMax: 5
}

async function mountCelebration(celebration = payload) {
  let tree = null
  await act(async () => {
    tree = TestRenderer.create(
      <CompletionCelebration theme={theme} celebration={celebration} onDone={() => {}} />
    )
  })
  return tree
}

// confetti pieces render as absolutely-positioned Animated.Views whose style
// array ends with the geometry object (position: 'absolute', top: 0)
function confettiCount(tree) {
  return tree.root.findAll(
    n =>
      Array.isArray(n.props?.style) &&
      n.props.style.length === 2 &&
      n.props.style[1] &&
      n.props.style[1].position === 'absolute' &&
      n.props.style[1].top === 0
  ).length
}

async function tapNice(tree) {
  const niceBtn = tree.root
    .findAllByType(FilledButton)
    .find(b => b.props.label === 'Nice!')
  await act(async () => {
    niceBtn.props.onPress()
  })
}

afterEach(() => {
  jest.clearAllMocks()
})

describe('celebration popup v1.7.0 (V1/O1/S1)', () => {
  test('the bar renders a vibrant gradient track and NO pointer notches', async () => {
    const tree = await mountCelebration()
    // the old notches were absolute Views with width 4 / height 12 inside
    // the segment — not one such geometry survives the v1.7.0 bar
    const notches = tree.root.findAll(
      n => n.props?.style && n.props.style.position === 'absolute' &&
        n.props.style.width === 4 && n.props.style.height === 12
    )
    expect(notches.length).toBe(0)
    // the vibrant track: a gradient renders where the plain gray rest
    // View used to — violet → pink → amber, desktop CSS parity
    const gradient = tree.root.findAll(n => Array.isArray(n.props?.colors))
    expect(gradient.length).toBe(1)
    expect(gradient[0].props.colors).toEqual(['#7c3aed', '#db2777', '#f59e0b'])
    // and the task's share still renders inside the bar row (RN View
    // matches both its component and host instance — assert existence)
    const barRow = tree.root.findAll(
      n => n.props?.style && n.props.style.flexDirection === 'row' &&
        n.props.style.height === 26 && n.props.style.borderRadius === 999
    )
    expect(barRow.length).toBeGreaterThan(0)
    act(() => tree.unmount())
  })

  test('while the card shows there is a Modal but NO scrim behind it', async () => {
    const tree = await mountCelebration()
    const modalRoot = tree.root.findByType(Modal)
    expect(modalRoot).toBeTruthy()
    // find the flex:1 wrapper View inside the modal: no backgroundColor set
    // — "no need to have the blurry overlay"
    const wrapper = tree.root.findAll(
      n => n.type === View && n.props.style && n.props.style.flex === 1
    )
    expect(wrapper.length).toBeGreaterThan(0)
    expect(wrapper[0].props.style.backgroundColor).toBeUndefined()
    act(() => tree.unmount())
  })

  test('the ONLY exit: chime at tap; then NO Modal — only the non-blocking storm', async () => {
    const tree = await mountCelebration()
    expect(confettiCount(tree)).toBe(0) // prepared, not yet rendered
    await tapNice(tree)
    // the chime fired with the tap itself, once — never at animation end
    expect(playCompletionSound).toHaveBeenCalledTimes(1)
    // the Modal is GONE the same tick: the card and its trapping Modal
    // vanish immediately, nothing intercepts touches anymore
    expect(tree.root.findAllByType(Modal).length).toBe(0)
    // only the confetti remains — carried by an absolute, non-blocking
    // (pointerEvents="none") layer (RN View matches its component and host
    // instance — assert existence and the non-blocking props)
    const stormLayer = tree.root.findAll(
      n => n.props?.pointerEvents === 'none' && Array.isArray(n.props?.style) !== true &&
        n.props.style && n.props.style.position === 'absolute' &&
        n.props.style.top === 0 && n.props.style.bottom === 0
    )
    expect(stormLayer.length).toBeGreaterThan(0)
    expect(confettiCount(tree)).toBeGreaterThan(0)
    act(() => tree.unmount())
  })

  test('release() drops the pre-warmed player with the celebration (no hoard)', async () => {
    const { releaseCompletionSound } = require('../src/completionSound.js')
    const tree = await mountCelebration()
    await tapNice(tree)
    act(() => tree.unmount())
    // unmounting the celebration releases everything pre-warmed for it
    expect(releaseCompletionSound).toHaveBeenCalled()
  })
})

