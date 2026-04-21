import React, { useEffect, useMemo, useRef } from 'react';
import { View, Text, StyleSheet, Animated, Easing, Image, Platform, useWindowDimensions } from 'react-native';
import { useRouter } from 'expo-router';
import { useAuth } from '../auth';

// Brand logo (bundled asset — reliable across native + web).
const SWIQ_LOGO = require('../assets/branding/swiq_hero_dark.png');

const BRAND = {
  bg: '#000000',
  blue: '#0E2E8A',
  blueLight: '#2B4FE5',
  green: '#5CB92A',
  yellow: '#F5D800',
};

export default function SplashScreen() {
  const router = useRouter();
  const { user, loading } = useAuth();
  const { width: winW, height: winH } = useWindowDimensions();

  const useNative = Platform.OS !== 'web';

  // Sized relative to current window, memoised.
  const s = useMemo(() => {
    const w = winW || 390;
    const h = winH || 844;
    const logo = Math.min(w * 0.82, 420);
    const orb = Math.min(w * 1.25, 800);
    return { w, h, logo, orb };
  }, [winW, winH]);

  const logoScale = useRef(new Animated.Value(0.88)).current;
  const logoOpacity = useRef(new Animated.Value(0)).current;
  const glowScale = useRef(new Animated.Value(0.85)).current;
  const glowOpacity = useRef(new Animated.Value(0.2)).current;
  const taglineOpacity = useRef(new Animated.Value(0)).current;
  const taglineTranslate = useRef(new Animated.Value(10)).current;
  const dot1 = useRef(new Animated.Value(0)).current;
  const dot2 = useRef(new Animated.Value(0)).current;
  const dot3 = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    // Glow breathing
    Animated.loop(
      Animated.sequence([
        Animated.parallel([
          Animated.timing(glowOpacity, { toValue: 0.55, duration: 1800, easing: Easing.inOut(Easing.quad), useNativeDriver: useNative }),
          Animated.timing(glowScale, { toValue: 1.08, duration: 1800, easing: Easing.inOut(Easing.quad), useNativeDriver: useNative }),
        ]),
        Animated.parallel([
          Animated.timing(glowOpacity, { toValue: 0.22, duration: 1800, easing: Easing.inOut(Easing.quad), useNativeDriver: useNative }),
          Animated.timing(glowScale, { toValue: 0.92, duration: 1800, easing: Easing.inOut(Easing.quad), useNativeDriver: useNative }),
        ]),
      ])
    ).start();

    Animated.parallel([
      Animated.timing(logoOpacity, { toValue: 1, duration: 750, easing: Easing.out(Easing.cubic), useNativeDriver: useNative }),
      Animated.spring(logoScale, { toValue: 1, friction: 7, tension: 55, useNativeDriver: useNative }),
    ]).start();

    Animated.sequence([
      Animated.delay(600),
      Animated.parallel([
        Animated.timing(taglineOpacity, { toValue: 1, duration: 600, useNativeDriver: useNative }),
        Animated.timing(taglineTranslate, { toValue: 0, duration: 600, easing: Easing.out(Easing.cubic), useNativeDriver: useNative }),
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

  return (
    <View style={styles.root} testID="swiq-splash">
      {/* Decorative orbs (sized to current window, safe when 0 at SSR) */}
      <View style={[styles.orbBlue, { width: s.orb, height: s.orb, borderRadius: s.orb / 2, top: -s.orb * 0.42, left: -s.orb * 0.35 }]} />
      <View style={[styles.orbGreen, { width: s.orb * 0.9, height: s.orb * 0.9, borderRadius: s.orb * 0.45, bottom: -s.orb * 0.45, right: -s.orb * 0.28 }]} />
      <View style={[styles.orbYellow, { top: Math.max(40, s.h * 0.18), right: Math.max(20, s.w * 0.1) }]} />

      {/* Glow behind logo */}
      <Animated.View
        style={[
          styles.glow,
          {
            width: s.logo * 1.18,
            height: s.logo * 1.18,
            borderRadius: s.logo * 0.6,
            opacity: glowOpacity,
            transform: [{ scale: glowScale }],
          },
        ]}
      />

      {/* Logo */}
      <Animated.View
        style={[styles.logoWrap, { opacity: logoOpacity, transform: [{ scale: logoScale }] }]}
      >
        <Image
          source={SWIQ_LOGO}
          style={{ width: s.logo, height: s.logo * 0.7 }}
          resizeMode="contain"
          testID="swiq-splash-logo"
        />
      </Animated.View>

      {/* Caption */}
      <Animated.View
        style={[styles.captionWrap, { opacity: taglineOpacity, transform: [{ translateY: taglineTranslate }] }]}
      >
        <View style={styles.captionPill}>
          <View style={styles.captionDot} />
          <Text style={styles.captionText}>LIVE QUEUE · REAL TIME · ANYWHERE</Text>
        </View>
      </Animated.View>

      {/* Loader dots */}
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
    opacity: 0.45,
  },
  orbGreen: {
    position: 'absolute',
    backgroundColor: BRAND.green,
    opacity: 0.22,
  },
  orbYellow: {
    position: 'absolute',
    width: 140, height: 140, borderRadius: 70,
    backgroundColor: BRAND.yellow, opacity: 0.10,
  },
  glow: {
    position: 'absolute',
    backgroundColor: BRAND.green,
  },
  logoWrap: {
    alignItems: 'center', justifyContent: 'center',
  },
  captionWrap: { marginTop: 14 },
  captionPill: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    paddingHorizontal: 14, paddingVertical: 9,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.09)',
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)',
  },
  captionDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: BRAND.green },
  captionText: { fontSize: 10, color: '#E3E8F5', fontWeight: '700', letterSpacing: 2.4 },
  dotsRow: {
    flexDirection: 'row', gap: 10,
    position: 'absolute',
  },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: BRAND.green },
});
