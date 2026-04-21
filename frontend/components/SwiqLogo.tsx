import React from 'react';
import { View, Text, StyleSheet, Platform } from 'react-native';

const BRAND = {
  blue: '#2D4FD9',
  green: '#5CB92A',
  greenLight: '#9BE861',
  yellow: '#F5D800',
  white: '#FFFFFF',
};

interface Props {
  size?: 'sm' | 'md' | 'lg';
  monochrome?: boolean;      // white-only variant for light headers on dark bg
  textColor?: string;        // primary color when monochrome
  withTick?: boolean;        // small check badge above
  withTagline?: boolean;
}

const SIZES = {
  sm: { font: 20, gap: 1, tick: 14, pad: 0 },
  md: { font: 30, gap: 2, tick: 18, pad: 0 },
  lg: { font: 44, gap: 3, tick: 24, pad: 0 },
};

export default function SwiqLogo({
  size = 'md',
  monochrome = false,
  textColor = '#0B1020',
  withTick = true,
  withTagline = false,
}: Props) {
  const dim = SIZES[size];

  const letters: Array<{ ch: string; color: string }> = monochrome
    ? [
        { ch: 'S', color: textColor },
        { ch: 'W', color: textColor },
        { ch: 'I', color: textColor },
        { ch: 'Q', color: textColor },
      ]
    : [
        { ch: 'S', color: BRAND.white },
        { ch: 'W', color: BRAND.blue },
        { ch: 'I', color: BRAND.yellow },
        { ch: 'Q', color: BRAND.green },
      ];

  // When monochrome (e.g. on a white header), S must still be visible.
  if (monochrome) {
    letters[0].color = textColor;
  }

  return (
    <View style={styles.wrap} testID="swiq-logo">
      {withTick ? (
        <View style={[styles.tickBadge, { width: dim.tick, height: dim.tick, borderRadius: dim.tick / 2 }]}>
          <View style={[styles.tickStem, { top: dim.tick * 0.22, left: dim.tick * 0.5, height: dim.tick * 0.45 }]} />
          <View style={[styles.tickFoot, { top: dim.tick * 0.38, left: dim.tick * 0.28, height: dim.tick * 0.22 }]} />
        </View>
      ) : null}

      <View style={[styles.letterRow, { gap: dim.gap }]}>
        {letters.map((L, i) => (
          <Text
            key={i}
            style={[
              styles.letter,
              {
                color: L.color,
                fontSize: dim.font,
                lineHeight: dim.font * 1.08,
              },
            ]}
          >
            {L.ch}
          </Text>
        ))}
      </View>

      {withTagline ? (
        <Text style={[styles.tagline, { fontSize: Math.max(9, dim.font * 0.28) }]}>
          SKIP THE WAIT
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', justifyContent: 'center' },
  tickBadge: {
    backgroundColor: BRAND.green,
    alignItems: 'center', justifyContent: 'center',
    marginBottom: 4,
    position: 'relative',
  },
  tickStem: {
    position: 'absolute',
    width: 2,
    backgroundColor: '#fff',
    borderRadius: 1,
    transform: [{ rotate: '40deg' }],
  },
  tickFoot: {
    position: 'absolute',
    width: 2,
    backgroundColor: '#fff',
    borderRadius: 1,
    transform: [{ rotate: '-45deg' }],
  },
  letterRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  letter: {
    fontWeight: '900',
    letterSpacing: -1.2,
    fontFamily: Platform.select({ ios: 'System', android: 'sans-serif-black', web: 'system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif' }),
    includeFontPadding: false,
  },
  tagline: {
    marginTop: 2,
    letterSpacing: 2.2,
    color: BRAND.green,
    fontWeight: '700',
  },
});
