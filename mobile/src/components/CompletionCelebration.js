// CompletionCelebration — the post-completion reward popup for Android
// (v1.6.0, mobile parity with desktop/src/components/CompletionCelebration.jsx
// per AGENT.md).
//
// v1.5.0 desktop behavior being mirrored (user request 2026-12-02):
//   - "(task category) task completed !" message on a medium popup
//   - the day's current score plus the points the task added
//   - a horizontal contribution bar: this task's share of the whole daily
//     score with pointer notches on BOTH ends of its segment
//
// v1.6.0 behavior (user request 2026-12-03, BOTH platforms):
//   - the popup NEVER auto-dismisses — the ONLY exit is its "Nice!" button
//     (Android hardware back is deliberately a no-op here)
//   - the chime plays on the "Nice!" TAP, not on completion (the player is
//     pre-warmed while the popup is on screen so the tap is instant)
//   - tapping "Nice!" fires a difficulty-scaled confetti storm rising
//     bottom-to-top (see ../confetti.js): the task's difficulty points
//     normalized inside the Difficulties [lowest, highest] point range —
//     hardest ⇒ almost the whole screen filled, easiest ⇒ the least
//   - the storm is PREPARED while the popup is visible (one shared
//     Animated.Value + per-piece interpolations built up front) and is
//     released with the popup — nothing is cached or hoarded

// v1.7.0 behavior (user request 2026-12-03 #2, BOTH platforms):
//   - the pointer notches on the bar are GONE; the main line itself is now
//     a vibrant violet→pink→amber gradient (expo-linear-gradient, already a
//     dependency)
//   - NO dim/scrim behind the card ("no need to have the blurry overlay")
//   - on the "Nice!" tap the Modal vanishes IMMEDIATELY and only the
//     confetti remains — as a plain absolute View with pointerEvents="none",
//     NOT inside a Modal, so it cannot block a single touch: the app is
//     fully interactive while the storm flies (no more staring at a dead
//     overlay waiting for the animation to end)
//   - the chime plays as the FIRST statement of the tap handler — the
//     exact moment of the click, never when the animation stops

import React, { useEffect, useMemo, useRef, useState } from 'react'
import { View, Text, Modal, Dimensions, Animated, Easing } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import { FilledButton } from './ui.js'
import { buildConfettiPlan, difficultyIntensity } from '../confetti.js'
import {
  prepareCompletionSound,
  playCompletionSound,
  releaseCompletionSound
} from '../completionSound.js'
import { SPACING, TYPE, RADIUS } from '../theme.js'

function formatPts(n) {
  return `${Math.round(n * 100) / 100} pts`
}

export function CompletionCelebration({ theme, celebration, onDone }) {
  const { categoryName, finalScore, dayBefore, dayAfter } = celebration

  const [bursting, setBursting] = useState(false)
  const burstTimerRef = useRef(null)

  // ---- pre-warm (while the popup is on screen) ------------------------
  // ONE shared progress value drives the whole storm; each piece's
  // transforms interpolate inside its own emission window. Everything is
  // built the moment the popup appears so the "Nice!" tap only has to start
  // the timer — zero lag, zero just-in-time allocation.
  const win = Dimensions.get('window')
  const width = win && win.width ? win.width : 360
  const height = win && win.height ? win.height : 640

  const plan = useMemo(
    () =>
      buildConfettiPlan({
        intensity: difficultyIntensity({
          value: celebration.difficultyValue,
          min: celebration.difficultyMin,
          max: celebration.difficultyMax
        }),
        width,
        height
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- plan is per-popup
    [celebration]
  )

  const progressRef = useRef(new Animated.Value(0))
  const progress = progressRef.current

  const pieceStyles = useMemo(
    () =>
      plan.pieces.map(p => {
        const start = p.delayFrac
        const end = p.delayFrac + p.spanFrac
        return {
          opacity: progress.interpolate({
            inputRange: [start, start + p.spanFrac * 0.15, start + p.spanFrac * 0.8, end],
            outputRange: [0, 1, 1, 0],
            extrapolate: 'clamp'
          }),
          transform: [
            {
              translateY: progress.interpolate({
                // rise from below the bottom edge to past the top edge
                inputRange: [start, end],
                outputRange: [height + 24, -64],
                extrapolate: 'clamp'
              })
            },
            {
              translateX: progress.interpolate({
                inputRange: [start, end],
                outputRange: [0, p.dx],
                extrapolate: 'clamp'
              })
            },
            {
              rotate: progress.interpolate({
                inputRange: [start, end],
                outputRange: ['0deg', `${p.spin}deg`],
                extrapolate: 'clamp'
              })
            }
          ]
        }
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- styles are per-popup
    [plan]
  )

  // pre-warm the audio player while the popup shows (no sound yet!)
  useEffect(() => {
    prepareCompletionSound()
  }, [celebration])

  // release EVERYTHING pre-warmed when the celebration goes away —
  // no cache, no hoarding between celebrations
  useEffect(
    () => () => {
      releaseCompletionSound()
      if (burstTimerRef.current) clearTimeout(burstTimerRef.current)
      progressRef.current.stopAnimation?.()
    },
    []
  )

  // ---- contribution bar geometry ---------------------------------------
  // full track = the day total AFTER this task; segment = this task's share
  const safeTotal = dayAfter > 0 ? dayAfter : 1
  const segmentShare = Math.max(finalScore / safeTotal, finalScore > 0 ? 0.02 : 0)
  const wholePct = Math.round((finalScore / safeTotal) * 100)
  const accent = theme.flowState

  const title = categoryName ? `${categoryName} task completed !` : 'Task completed !'

  // ---- the ONLY exit: the "Nice!" button --------------------------------
  // The chime is issued as the VERY FIRST statement — the exact moment of
  // the tap, before any animation starts, never when it stops. The card and
  // the Modal vanish immediately; the storm flies on a non-blocking layer
  // (see the burst render below) and unmounts after the last piece. Nothing
  // is cached or hoarded — every celebration is released with it.
  const handleNice = () => {
    if (bursting) return
    playCompletionSound()
    setBursting(true)
    progress.setValue(0)
    Animated.timing(progress, {
      toValue: 1,
      duration: plan.durationMs,
      easing: Easing.linear,
      useNativeDriver: true
    }).start()
    burstTimerRef.current = setTimeout(() => {
      burstTimerRef.current = null
      onDone()
    }, plan.durationMs)
  }

  // ---- the storm layer: OUTSIDE any Modal, blocking NOTHING --------------
  // v1.7.0: while bursting there is no Modal, no scrim, nothing that can
  // intercept a touch — just an absolute full-screen View with
  // pointerEvents="none" (the confetti is purely cosmetic; the app behind
  // it is fully interactive). It unmounts itself via onDone once the last
  // piece has finished rising.
  if (bursting) {
    return (
      <View
        pointerEvents="none"
        style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
      >
        {plan.pieces.map((p, i) => (
          <Animated.View
            key={i}
            style={[
              pieceStyles[i],
              {
                position: 'absolute',
                top: 0,
                left: `${p.leftPct}%`,
                width: p.width,
                height: p.height,
                backgroundColor: p.color,
                borderRadius: p.round ? 5 : 2
              }
            ]}
          />
        ))}
      </View>
    )
  }

  return (
    <Modal
      transparent
      visible
      animationType="fade"
      // hardware back must NOT dismiss the popup — "Nice!" is the only exit
      onRequestClose={() => {}}
    >
      <View
        style={{
          flex: 1,
          // v1.7.0: NO scrim — "no need to have the blurry overlay". The
          // card floats on its own shadow; nothing dims or blurs the app.
          alignItems: 'center',
          justifyContent: 'center',
          padding: SPACING.xl
        }}
      >
        <View
          style={{
            width: '100%',
            maxWidth: 400,
            backgroundColor: theme.bgPrimary,
            borderRadius: RADIUS.lg,
            padding: SPACING.xl,
            alignItems: 'center'
          }}
        >
            {/* title */}
            <Text style={{ color: theme.textPrimary, fontSize: 19, fontWeight: '700', textAlign: 'center', marginBottom: SPACING.md }}>
              {title}
            </Text>

            {/* day score row */}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, marginBottom: SPACING.lg }}>
              <Text style={{ color: theme.textSecondary, ...TYPE.body }}>
                Today: <Text style={{ color: theme.textPrimary, fontWeight: '700' }}>{formatPts(dayAfter)}</Text>
              </Text>
              <View style={{ backgroundColor: accent, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 3 }}>
                <Text style={{ color: '#ffffff', fontWeight: '700', fontSize: 13 }}>
                  +{formatPts(finalScore)}
                </Text>
              </View>
            </View>

            {/* horizontal contribution bar (v1.7.0: pointers REMOVED, the
                main line is a vibrant violet→pink→amber gradient — desktop
                CSS parity): [‾‾ vibrant track ‾‾|## this task's share ##] */}
            <View
              style={{
                width: '100%',
                height: 26,
                flexDirection: 'row',
                borderRadius: 999,
                overflow: 'hidden',
                borderWidth: 1,
                borderColor: theme.border,
                backgroundColor: theme.bgTertiary
              }}
            >
              <LinearGradient
                colors={['#7c3aed', '#db2777', '#f59e0b']}
                start={{ x: 0, y: 0.5 }}
                end={{ x: 1, y: 0.5 }}
                style={{ flex: Math.max(1 - segmentShare, 0.001) }}
              />
              {finalScore > 0 ? (
                <View style={{ flex: Math.max(segmentShare, 0.001), backgroundColor: accent }} />
              ) : null}
            </View>

            <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: SPACING.md, marginTop: SPACING.sm, marginBottom: SPACING.lg, flexWrap: 'wrap', justifyContent: 'center' }}>
              <Text style={{ color: accent, fontWeight: '700', fontSize: 15 }}>
                {wholePct}% of today's score
              </Text>
              <Text style={{ color: theme.textMuted, fontSize: 12 }}>
                {formatPts(finalScore)} of {formatPts(dayAfter)}
                {dayBefore > 0 ? ` (was ${formatPts(dayBefore)})` : ''}
              </Text>
            </View>

            <FilledButton
              theme={theme}
              label="Nice!"
              onPress={handleNice}
              style={{ minWidth: 140 }}
            />
          </View>
      </View>
    </Modal>
  )
}
