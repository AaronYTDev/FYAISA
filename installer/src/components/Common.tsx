import * as React from 'react';
import {useEffect, useState} from 'react';
import {Image, Text, View} from 'react-native';
import {Pressable} from '@amazon-devices/react-native-kepler';
import {APP_ICONS} from '../constants';
import {RAINBOW, useAppTheme} from '../theme';
import {HubApp} from '../types';
import {remoteIcon} from '../utils';

/**
 * An app's icon in the list and detail views. A bundled copy wins when we ship
 * one (instant, and it still shows with no network); otherwise the app's own
 * art is loaded from the repo. Resets failure state when the app changes.
 */
export const AppIcon = ({app, style}: {app: HubApp; style: any}) => {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [app.id, app.icon]);

  const remote = remoteIcon(app);
  const source = APP_ICONS[app.id] ?? (!failed ? remote : null);
  if (!source) {
    return null;
  }
  return <Image style={style} source={source} onError={() => setFailed(true)} />;
};

export const Badge = ({label, color}: {label: string; color: string}) => {
  const {styles} = useAppTheme();
  return (
    <View style={[styles.badge, {borderColor: color}]}>
      <Text style={[styles.badgeText, {color}]}>{label}</Text>
    </View>
  );
};

export const ToolRow = ({
  title,
  summary,
  action,
  danger,
  onPress,
}: {
  title: string;
  summary: string;
  action: string;
  danger?: boolean;
  onPress: () => void;
}) => {
  const {styles} = useAppTheme();
  return (
    <Pressable
      focusable
      style={({focused, pressed}) => [
        styles.toolRow,
        focused && styles.rowFocused,
        focused && styles.focused,
        pressed && styles.controlPressed,
      ]}
      onPress={onPress}>
      <View style={styles.toolMain}>
        <Text style={[styles.toolTitle, danger && styles.toolDanger]}>{title}</Text>
        <Text style={styles.toolSummary}>{summary}</Text>
      </View>
      <Text style={styles.toolOpen}>{action}</Text>
    </Pressable>
  );
};

export const DebloatRow = ({
  title,
  subtitle,
  checked,
  first,
  onPress,
}: {
  title: string;
  subtitle?: string;
  checked: boolean;
  first: boolean;
  onPress: () => void;
}) => {
  const {styles} = useAppTheme();
  return (
    <Pressable
      hasTVPreferredFocus={first}
      focusable
      style={({focused, pressed}) => [
        styles.toolRow,
        focused && styles.rowFocused,
        focused && styles.focused,
        pressed && styles.controlPressed,
      ]}
      onPress={onPress}>
      <View style={[styles.checkBox, checked && styles.checkBoxOn]}>
        {checked ? <Text style={styles.checkMark}>✓</Text> : null}
      </View>
      <View style={styles.toolMain}>
        <Text style={styles.toolTitle}>{title}</Text>
        {subtitle ? <Text style={styles.toolSummary}>{subtitle}</Text> : null}
      </View>
      <Text style={styles.toolOpen}>{checked ? 'Remove' : 'Keep'}</Text>
    </Pressable>
  );
};

export const SwatchGrid = ({
  colors,
  value,
  onPick,
}: {
  colors: string[];
  value: string;
  onPick: (color: string) => void;
}) => {
  const {styles, rainbowHex} = useAppTheme();
  const active = String(value).toLowerCase();
  return (
    <View style={styles.swatchGrid}>
      {colors.map(c => {
        const on = c.toLowerCase() === active;
        return (
          <Pressable
            key={c}
            focusable
            style={({focused, pressed}) => [
              styles.swatch,
              {backgroundColor: c === RAINBOW ? rainbowHex : c},
              on && styles.swatchOn,
              focused && styles.focused,
              pressed && styles.controlPressed,
            ]}
            onPress={() => onPick(c)}>
            {on ? <View style={styles.swatchCheck} /> : null}
          </Pressable>
        );
      })}
    </View>
  );
};
