/**
 * Interactive first-time walkthrough for FYAISA Hub on Vega OS.
 *
 * Uses only native-driver transform/opacity animations and static focus rings
 * so it stays smooth and crash-free on Fire TV Stick Kepler builds.
 */
import * as React from 'react';
import {useEffect, useRef, useState} from 'react';
import {Animated, Easing, StyleSheet, Text, View} from 'react-native';
import {Pressable} from '@amazon-devices/react-native-kepler';
import {useAppTheme} from './theme';

type Step = {
  kicker: string;
  title: string;
  body: string;
  tip: string;
};

const STEPS: Step[] = [
  {
    kicker: 'STEP 1 OF 4  ·  WELCOME',
    title: 'Welcome to FYAISA',
    body: 'Your couch-friendly homebrew shop for Vega OS Fire TV. Use the D-pad to move, OK to pick, and Back to return to the previous screen.',
    tip: 'You can replay this walkthrough anytime from About -> Replay Tutorial.',
  },
  {
    kicker: 'STEP 2 OF 4  ·  APPS & GAMES',
    title: 'Browse by Category',
    body: 'Open Apps to filter by Media, Games, Tools, or Installed. New offline games like BlockDrop and NeonBreak plus upgraded VegaTube, 2048, and TV Timer are ready to install.',
    tip: 'When updates ship, one tap on Update All refreshes every installed app.',
  },
  {
    kicker: 'STEP 3 OF 4  ·  ZERO-HASSLE ELEVSH',
    title: 'Set Up ElevSH Once',
    body: 'Vega OS blocks apps from installing packages directly, so your PC builds and pushes apps over ElevSH. Run "fyaisa service install" once on your PC to keep ElevSH running silently in the background.',
    tip: 'After pairing once, FYAISA reconnects automatically whenever your PC is on.',
  },
  {
    kicker: 'STEP 4 OF 4  ·  REMOTE BUTTONS',
    title: 'Remap Remote Shortcut Buttons',
    body: 'Want the YouTube button on your Fire TV remote to launch VegaTube, or the Netflix button to open Cinevega? Open Remote Buttons from the main menu to remap any shortcut app.',
    tip: 'Remaps are reversible anytime by uninstalling the remapped app and reinstalling from Amazon Appstore.',
  },
];

export const Tutorial = ({
  onFinish,
  onOpenElevsh,
}: {
  onFinish: () => void;
  onOpenElevsh: () => void;
}) => {
  const {resolved, styles: hubStyles} = useAppTheme();
  const [stepIndex, setStepIndex] = useState(0);
  const fade = useRef(new Animated.Value(1)).current;
  const slideY = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    fade.setValue(0);
    slideY.setValue(18);
    Animated.parallel([
      Animated.timing(fade, {
        toValue: 1,
        duration: 220,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(slideY, {
        toValue: 0,
        duration: 220,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]).start();
  }, [stepIndex, fade, slideY]);

  const step = STEPS[stepIndex];
  const isFirst = stepIndex === 0;
  const isLast = stepIndex === STEPS.length - 1;

  return (
    <View style={[local.screen, {backgroundColor: resolved.bg}]}>
      <View style={local.progressRow}>
        {STEPS.map((s, i) => (
          <View
            key={s.kicker}
            style={[
              local.progressBar,
              {
                backgroundColor:
                  i <= stepIndex ? resolved.accent : resolved.surfaceKey,
              },
            ]}
          />
        ))}
      </View>

      <Animated.View
        style={[
          local.card,
          {
            backgroundColor: resolved.surface,
            borderColor: resolved.border,
            opacity: fade,
            transform: [{translateY: slideY}],
          },
        ]}>
        <Text style={[local.kicker, {color: resolved.accent}]}>
          {step.kicker}
        </Text>
        <Text style={[local.title, {color: resolved.text}]}>{step.title}</Text>
        <Text style={[local.body, {color: resolved.textBody}]}>{step.body}</Text>
        <View
          style={[
            local.tipBox,
            {backgroundColor: resolved.surfaceAlt, borderColor: resolved.border},
          ]}>
          <Text style={[local.tipText, {color: resolved.textSoft}]}>
            {step.tip}
          </Text>
        </View>
      </Animated.View>

      <View style={local.actions}>
        {!isFirst ? (
          <Pressable
            focusable
            style={({focused, pressed}) => [
              local.btn,
              {backgroundColor: resolved.surfaceKey},
              focused && hubStyles.focused,
              pressed && hubStyles.controlPressed,
            ]}
            onPress={() => setStepIndex(i => Math.max(0, i - 1))}>
            <Text style={[local.btnText, {color: resolved.text}]}>Previous</Text>
          </Pressable>
        ) : (
          <Pressable
            focusable
            style={({focused, pressed}) => [
              local.btn,
              {backgroundColor: resolved.surfaceKey},
              focused && hubStyles.focused,
              pressed && hubStyles.controlPressed,
            ]}
            onPress={onFinish}>
            <Text style={[local.btnText, {color: resolved.textDim}]}>Skip</Text>
          </Pressable>
        )}

        {isLast ? (
          <>
            <Pressable
              hasTVPreferredFocus
              focusable
              style={({focused, pressed}) => [
                local.btn,
                {backgroundColor: resolved.success},
                focused && hubStyles.focused,
                pressed && hubStyles.controlPressed,
              ]}
              onPress={onFinish}>
              <Text style={[local.btnText, {color: resolved.successButtonText}]}>
                Start Exploring
              </Text>
            </Pressable>
            <Pressable
              focusable
              style={({focused, pressed}) => [
                local.btn,
                {backgroundColor: resolved.accent},
                focused && hubStyles.focused,
                pressed && hubStyles.controlPressed,
              ]}
              onPress={onOpenElevsh}>
              <Text style={[local.btnText, {color: resolved.accentText}]}>
                Set Up ElevSH Now
              </Text>
            </Pressable>
          </>
        ) : (
          <Pressable
            hasTVPreferredFocus
            focusable
            style={({focused, pressed}) => [
              local.btn,
              {backgroundColor: resolved.accent},
              focused && hubStyles.focused,
              pressed && hubStyles.controlPressed,
            ]}
            onPress={() => setStepIndex(i => Math.min(STEPS.length - 1, i + 1))}>
            <Text style={[local.btnText, {color: resolved.accentText}]}>
              Next
            </Text>
          </Pressable>
        )}
      </View>
    </View>
  );
};

const local = StyleSheet.create({
  screen: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 72,
    paddingVertical: 48,
  },
  progressRow: {
    flexDirection: 'row',
    width: '100%',
    maxWidth: 860,
    gap: 12,
    marginBottom: 26,
  },
  progressBar: {
    flex: 1,
    height: 7,
    borderRadius: 4,
  },
  card: {
    width: '100%',
    maxWidth: 860,
    borderRadius: 18,
    borderWidth: 2,
    padding: 40,
  },
  kicker: {
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: 2.5,
  },
  title: {
    fontSize: 42,
    fontWeight: '800',
    marginTop: 10,
  },
  body: {
    fontSize: 22,
    lineHeight: 33,
    marginTop: 16,
  },
  tipBox: {
    marginTop: 24,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 20,
    paddingVertical: 14,
  },
  tipText: {
    fontSize: 17,
    lineHeight: 25,
  },
  actions: {
    flexDirection: 'row',
    width: '100%',
    maxWidth: 860,
    justifyContent: 'flex-end',
    gap: 14,
    marginTop: 26,
  },
  btn: {
    borderRadius: 10,
    borderWidth: 4,
    borderColor: 'transparent',
    paddingHorizontal: 28,
    paddingVertical: 14,
  },
  btnText: {
    fontSize: 20,
    fontWeight: '700',
  },
});
