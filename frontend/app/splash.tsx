import React, { useEffect, useRef } from 'react';
import { View, Text, StyleSheet, Animated, Easing, Platform } from 'react-native';
import { useRouter } from 'expo-router';
import { useAuth } from '../auth';
import SwiqLogo from '../components/SwiqLogo';

const BRAND = {
  bg: '#05060A',
  blue: '#2D4FD9',
  green: '#5CB92A',
  yellow: '#F5D800',
};

export default function SplashScreen() {
  const router = useRouter();
  const { user, loading } = useAuth();
  const useNative = Platform.OS !== 'web';

  const dot1 = useRef(new Animated.Value(0)).current;
  const dot2 = useRef(new Animated.Value(0)).current;
  const dot3 = useRef(new Animated.Value(0)).current;

  useEffect(() => {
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
    }, 2200);
    return () => clearTimeout(t);
  }, [loading, user, router]);

  return (
    <View style={styles.root} testID="swiq-splash">
      {/* soft subtle accent (no big circle) */}
      <View style={styles.accentTop} />
      <View style={styles.accentBottom} />

      {/* Logo in center — medium size */}
      <View style={styles.center}>
        <SwiqLogo size="lg" withTick withTagline={false} />
        <View style={styles.pill}>
          <View style={styles.pillDot} />
          <Text style={styles.pillText}>SKIP THE WAIT · LIVE QUEUE</Text>
        </View>
      </View>

      {/* small loader dots at bottom */}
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
    backgroundColor: BRAND.bg,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  accentTop: {
    position: 'absolute',
    top: -80, right: -80,
    width: 220, height: 220, borderRadius: 110,
    backgroundColor: BRAND.blue, opacity: 0.12,
  },
  accentBottom: {
    position: 'absolute',
    bottom: -90, left: -60,
    width: 200, height: 200, borderRadius: 100,
    backgroundColor: BRAND.green, opacity: 0.10,
  },
  center: { alignItems: 'center', gap: 14 },
  pill: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    paddingHorizontal: 14, paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.07)',
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)',
  },
  pillDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: BRAND.green },
  pillText: { fontSize: 10, color: '#D5DBE8', fontWeight: '700', letterSpacing: 2.2 },
  dotsRow: {
    flexDirection: 'row', gap: 8,
    position: 'absolute', bottom: 56,
  },
  dot: { width: 7, height: 7, borderRadius: 3.5, backgroundColor: BRAND.green },
});
