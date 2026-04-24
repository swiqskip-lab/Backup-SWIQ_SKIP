import React, { useEffect, useRef } from 'react';
import { View, Text, StyleSheet, Animated, Platform, useWindowDimensions } from 'react-native';
import { useRouter } from 'expo-router';
import { useAuth } from '../auth';
import SwiqLogo from '../components/SwiqLogo';

// Brand palette, tuned to match the SWIQ logo's deep blue.
const BRAND = {
  bgTop: '#0B1F6E',      // deep royal blue (top of gradient)
  bgMid: '#0A1A4A',      // matches logo tile
  bgBot: '#050D2C',      // near-black at bottom
  blueHalo: '#4A6EFF',   // bright blue glow
  green: '#5CB92A',
  yellow: '#F5D800',
  white: '#FFFFFF',
};

export default function SplashScreen() {
  const router = useRouter();
  const { user, loading } = useAuth();
  const { width: winW, height: winH } = useWindowDimensions();
  const useNative = Platform.OS !== 'web';

  // Logo scales to fit: ~55% of screen width, capped.
  const logoSize = Math.min((winW || 390) * 0.58, 240);

  const haloScale = useRef(new Animated.Value(0.9)).current;
  const haloOpacity = useRef(new Animated.Value(0.25)).current;
  const logoFloat = useRef(new Animated.Value(0)).current;
  const dot1 = useRef(new Animated.Value(0)).current;
  const dot2 = useRef(new Animated.Value(0)).current;
  const dot3 = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    // Breathing halo behind the logo
    Animated.loop(
      Animated.sequence([
        Animated.parallel([
          Animated.timing(haloOpacity, { toValue: 0.55, duration: 1800, useNativeDriver: useNative }),
          Animated.timing(haloScale, { toValue: 1.08, duration: 1800, useNativeDriver: useNative }),
        ]),
        Animated.parallel([
          Animated.timing(haloOpacity, { toValue: 0.25, duration: 1800, useNativeDriver: useNative }),
          Animated.timing(haloScale, { toValue: 0.92, duration: 1800, useNativeDriver: useNative }),
        ]),
      ])
    ).start();

    // Gentle logo float
    Animated.loop(
      Animated.sequence([
        Animated.timing(logoFloat, { toValue: 1, duration: 2200, useNativeDriver: useNative }),
        Animated.timing(logoFloat, { toValue: 0, duration: 2200, useNativeDriver: useNative }),
      ])
    ).start();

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
    }, 2400);
    return () => clearTimeout(t);
  }, [loading, user, router]);

  const floatY = logoFloat.interpolate({ inputRange: [0, 1], outputRange: [0, -6] });

  return (
    <View style={styles.root} testID="swiq-splash">
      {/* Gradient-like layered background (faux-gradient via stacked Views so it works everywhere) */}
      <View style={[StyleSheet.absoluteFill, { backgroundColor: BRAND.bgMid }]} />
      <View style={styles.topWash} />
      <View style={styles.bottomWash} />

      {/* Modern geometric accents */}
      <View style={styles.ringLg} />
      <View style={styles.ringSm} />
      <View style={styles.yellowDot} />
      <View style={styles.greenDot} />

      {/* Animated soft halo right behind the logo */}
      <Animated.View
        style={[
          styles.halo,
          {
            width: logoSize * 1.55,
            height: logoSize * 1.55,
            borderRadius: logoSize * 0.775,
            opacity: haloOpacity,
            transform: [{ scale: haloScale }],
          },
        ]}
      />

      {/* Logo card (bigger, white frame so the blue-tile rectangle pops) */}
      <Animated.View style={[styles.logoFrame, { transform: [{ translateY: floatY }] }]}>
        <SwiqLogo size={logoSize} shadow testID="splash-main-logo" />
      </Animated.View>

      {/* Caption pill */}
      <View style={styles.pill}>
        <View style={styles.pillDot} />
        <Text style={styles.pillText}>SKIP THE WAIT · LIVE YOUR QUEUE</Text>
      </View>

      {/* Loader dots */}
      <View style={styles.dotsRow}>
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
    backgroundColor: BRAND.bgMid,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  topWash: {
    position: 'absolute', top: 0, left: 0, right: 0,
    height: '55%',
    backgroundColor: BRAND.bgTop,
    opacity: 0.55,
  },
  bottomWash: {
    position: 'absolute', bottom: 0, left: 0, right: 0,
    height: '40%',
    backgroundColor: BRAND.bgBot,
    opacity: 0.6,
  },
  ringLg: {
    position: 'absolute',
    top: -140, right: -140,
    width: 300, height: 300, borderRadius: 150,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  ringSm: {
    position: 'absolute',
    bottom: 40, left: -80,
    width: 180, height: 180, borderRadius: 90,
    borderWidth: 1,
    borderColor: 'rgba(92,185,42,0.18)',
  },
  yellowDot: {
    position: 'absolute',
    top: '22%', left: '14%',
    width: 8, height: 8, borderRadius: 4,
    backgroundColor: BRAND.yellow, opacity: 0.55,
  },
  greenDot: {
    position: 'absolute',
    bottom: '28%', right: '18%',
    width: 10, height: 10, borderRadius: 5,
    backgroundColor: BRAND.green, opacity: 0.6,
  },
  halo: {
    position: 'absolute',
    backgroundColor: BRAND.blueHalo,
  },
  logoFrame: {
    padding: 16,
    borderRadius: 44,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pill: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    marginTop: 24,
    paddingHorizontal: 16, paddingVertical: 10,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.10)',
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.2)',
  },
  pillDot: { width: 7, height: 7, borderRadius: 3.5, backgroundColor: BRAND.green },
  pillText: { fontSize: 11, color: '#E8ECFA', fontWeight: '700', letterSpacing: 2.4 },
  dotsRow: {
    flexDirection: 'row', gap: 10,
    position: 'absolute', bottom: 56,
  },
  dot: { width: 9, height: 9, borderRadius: 4.5, backgroundColor: BRAND.green },
});
