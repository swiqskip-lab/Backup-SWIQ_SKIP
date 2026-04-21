import React, { useEffect, useMemo, useRef } from 'react';
import { View, Text, StyleSheet, Animated, Easing, Platform, useWindowDimensions } from 'react-native';
import { useRouter } from 'expo-router';
import { useAuth } from '../auth';

// ================================================================
// SWIQ brand — rendered as pure primitives so it ALWAYS shows,
// on every platform (iOS, Android, and Expo Web SSR preview).
// Palette taken from the uploaded logo artworks.
// ================================================================
const BRAND = {
  bg: '#05060A',
  panel: '#0B1020',
  blue: '#0E2E8A',
  blueBright: '#2D4FD9',
  green: '#5CB92A',
  greenLight: '#9BE861',
  yellow: '#F5D800',
  yellowWarm: '#FFC03A',
  white: '#FFFFFF',
};

export default function SplashScreen() {
  const router = useRouter();
  const { user, loading } = useAuth();
  const { width: winW, height: winH } = useWindowDimensions();
  const useNative = Platform.OS !== 'web';

  const s = useMemo(() => {
    const w = winW || 390;
    const h = winH || 844;
    const logoFont = Math.min(w * 0.24, 108);
    const tileSize = Math.min(w * 0.18, 84);
    const orb = Math.min(w * 1.2, 720);
    return { w, h, logoFont, tileSize, orb };
  }, [winW, winH]);

  const introOpacity = useRef(new Animated.Value(1)).current;
  const introScale = useRef(new Animated.Value(1)).current;
  const tagOpacity = useRef(new Animated.Value(1)).current;
  const tagTranslate = useRef(new Animated.Value(0)).current;
  const glowOpacity = useRef(new Animated.Value(0.35)).current;
  const glowScale = useRef(new Animated.Value(1)).current;
  const dot1 = useRef(new Animated.Value(0)).current;
  const dot2 = useRef(new Animated.Value(0)).current;
  const dot3 = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.loop(
      Animated.sequence([
        Animated.parallel([
          Animated.timing(glowOpacity, { toValue: 0.55, duration: 1800, easing: Easing.inOut(Easing.quad), useNativeDriver: useNative }),
          Animated.timing(glowScale, { toValue: 1.05, duration: 1800, easing: Easing.inOut(Easing.quad), useNativeDriver: useNative }),
        ]),
        Animated.parallel([
          Animated.timing(glowOpacity, { toValue: 0.22, duration: 1800, easing: Easing.inOut(Easing.quad), useNativeDriver: useNative }),
          Animated.timing(glowScale, { toValue: 0.9, duration: 1800, easing: Easing.inOut(Easing.quad), useNativeDriver: useNative }),
        ]),
      ])
    ).start();

    Animated.parallel([
      Animated.timing(introOpacity, { toValue: 1, duration: 700, easing: Easing.out(Easing.cubic), useNativeDriver: useNative }),
      Animated.spring(introScale, { toValue: 1, friction: 7, tension: 60, useNativeDriver: useNative }),
    ]).start();

    Animated.sequence([
      Animated.delay(450),
      Animated.parallel([
        Animated.timing(tagOpacity, { toValue: 1, duration: 600, useNativeDriver: useNative }),
        Animated.timing(tagTranslate, { toValue: 0, duration: 600, easing: Easing.out(Easing.cubic), useNativeDriver: useNative }),
      ]),
    ]).start();

    const pulse = (v: Animated.Value, delay: number) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(delay),
          Animated.timing(v, { toValue: 1, duration: 450, useNativeDriver: useNative }),
          Animated.timing(v, { toValue: 0, duration: 450, useNativeDriver: useNative }),
        ])
      );
    const a = pulse(dot1, 0);
    const b = pulse(dot2, 150);
    const c = pulse(dot3, 300);
    a.start(); b.start(); c.start();
    return () => { a.stop(); b.stop(); c.stop(); };
  }, []);

  useEffect(() => {
    if (loading) return;
    const t = setTimeout(() => {
      router.replace(user ? '/(tabs)' : '/login');
    }, 2600);
    return () => clearTimeout(t);
  }, [loading, user, router]);

  // Letter colors matching the SWIQ logo: S=white, W=blue, I=yellow, Q=green.
  const letters: Array<{ ch: string; color: string }> = [
    { ch: 'S', color: BRAND.white },
    { ch: 'W', color: BRAND.blueBright },
    { ch: 'I', color: BRAND.yellow },
    { ch: 'Q', color: BRAND.green },
  ];

  return (
    <View style={styles.root} testID="swiq-splash">
      {/* background orbs */}
      <View style={[styles.orbBlue, { width: s.orb, height: s.orb, borderRadius: s.orb / 2, top: -s.orb * 0.42, left: -s.orb * 0.35 }]} />
      <View style={[styles.orbGreen, { width: s.orb * 0.9, height: s.orb * 0.9, borderRadius: s.orb * 0.45, bottom: -s.orb * 0.45, right: -s.orb * 0.28 }]} />
      <View style={[styles.orbYellow, { top: Math.max(40, s.h * 0.16), right: Math.max(18, s.w * 0.08) }]} />

      {/* Glow behind the wordmark */}
      <Animated.View
        style={[
          styles.glow,
          {
            width: s.tileSize * 5.2,
            height: s.tileSize * 5.2,
            borderRadius: s.tileSize * 2.6,
            opacity: glowOpacity,
            transform: [{ scale: glowScale }],
          },
        ]}
      />

      {/* SWIQ wordmark (plain View - guaranteed render) */}
      <View testID="swiq-wordmark" style={styles.wordmarkWrap}>
        {/* Check-tick badge hovering above the letters */}
        <View style={styles.tickRow}>
          <View style={styles.tickBadge}>
            <View style={styles.tickStem} />
            <View style={styles.tickFoot} />
          </View>
        </View>

        <View style={styles.letterRow}>
          {letters.map((L, i) => (
            <Text
              key={i}
              style={[
                styles.letter,
                {
                  color: L.color,
                  fontSize: s.logoFont,
                  lineHeight: s.logoFont * 1.08,
                  textShadowColor: L.color,
                  textShadowRadius: 18,
                  textShadowOffset: { width: 0, height: 0 },
                },
              ]}
            >
              {L.ch}
            </Text>
          ))}
        </View>

        {/* Accent swoosh under letters */}
        <View style={styles.swooshRow}>
          <View style={[styles.swooshPiece, { backgroundColor: BRAND.green, width: s.tileSize * 0.9 }]} />
          <View style={[styles.swooshPiece, { backgroundColor: BRAND.yellowWarm, width: s.tileSize * 0.55 }]} />
          <View style={[styles.swooshDot, { backgroundColor: BRAND.green }]} />
        </View>
      </View>

      {/* Tagline pill (plain View) */}
      <View style={styles.taglineWrap}>
        <View style={styles.taglinePill}>
          <View style={styles.taglineDot} />
          <Text style={styles.taglineText}>SKIP THE WAIT · LIVE QUEUE</Text>
        </View>
      </View>

      {/* Loader dots at bottom */}
      <View style={[styles.dotsRow, { bottom: Math.max(s.h * 0.08, 56) }]}>
        {[dot1, dot2, dot3].map((d, i) => (
          <Animated.View
            key={i}
            style={[
              styles.dot,
              {
                opacity: d.interpolate({ inputRange: [0, 1], outputRange: [0.3, 1] }),
                transform: [{ scale: d.interpolate({ inputRange: [0, 1], outputRange: [0.8, 1.2] }) }],
              },
            ]}
          />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: BRAND.bg,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  orbBlue: {
    position: 'absolute',
    backgroundColor: BRAND.blue,
    opacity: 0.38,
  },
  orbGreen: {
    position: 'absolute',
    backgroundColor: BRAND.green,
    opacity: 0.18,
  },
  orbYellow: {
    position: 'absolute',
    width: 130, height: 130, borderRadius: 65,
    backgroundColor: BRAND.yellow, opacity: 0.10,
  },
  glow: {
    position: 'absolute',
    backgroundColor: BRAND.green,
  },
  wordmarkWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
    paddingVertical: 20,
  },
  tickRow: {
    marginBottom: 10,
    alignItems: 'center',
  },
  tickBadge: {
    width: 36, height: 36, borderRadius: 18,
    backgroundColor: BRAND.green,
    alignItems: 'center', justifyContent: 'center',
    borderWidth: 2, borderColor: BRAND.greenLight,
    position: 'relative',
  },
  tickStem: {
    position: 'absolute',
    width: 3, height: 16,
    backgroundColor: '#fff',
    borderRadius: 1.5,
    left: 18, top: 8,
    transform: [{ rotate: '40deg' }],
  },
  tickFoot: {
    position: 'absolute',
    width: 3, height: 8,
    backgroundColor: '#fff',
    borderRadius: 1.5,
    left: 11, top: 14,
    transform: [{ rotate: '-45deg' }],
  },
  letterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  letter: {
    fontWeight: '900',
    letterSpacing: -2,
    fontFamily: Platform.select({ ios: 'System', android: 'sans-serif-black', web: 'system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif' }),
    includeFontPadding: false,
  },
  swooshRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 10,
  },
  swooshPiece: {
    height: 5,
    borderRadius: 3,
  },
  swooshDot: {
    width: 6, height: 6, borderRadius: 3,
  },
  taglineWrap: { marginTop: 20 },
  taglinePill: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    paddingHorizontal: 16, paddingVertical: 10,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)',
  },
  taglineDot: { width: 7, height: 7, borderRadius: 3.5, backgroundColor: BRAND.green },
  taglineText: { fontSize: 11, color: '#E3E8F5', fontWeight: '700', letterSpacing: 2.6 },
  dotsRow: {
    flexDirection: 'row', gap: 10,
    position: 'absolute',
  },
  dot: { width: 9, height: 9, borderRadius: 4.5, backgroundColor: BRAND.green },
});
