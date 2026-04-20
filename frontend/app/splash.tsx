import React, { useEffect, useRef } from 'react';
import { View, Image, Text, StyleSheet, Animated, Easing, Dimensions } from 'react-native';
import { useRouter } from 'expo-router';
import { useAuth } from '../auth';

const BRAND = {
  bg: '#0E2E8A',
  bgDeep: '#0A2467',
  green: '#5CB92A',
  yellow: '#F5D800',
};

const LOGO_URL = 'https://customer-assets.emergentagent.com/job_wait-status-live/artifacts/jv0eekfk_ChatGPT%20Image%20Apr%2020%2C%202026%2C%2006_30_11%20PM.png';

export default function SplashScreen() {
  const router = useRouter();
  const { user, loading } = useAuth();

  const logoScale = useRef(new Animated.Value(0.6)).current;
  const logoOpacity = useRef(new Animated.Value(0)).current;
  const tagOpacity = useRef(new Animated.Value(0)).current;
  const tagTranslate = useRef(new Animated.Value(20)).current;
  const dot1 = useRef(new Animated.Value(0)).current;
  const dot2 = useRef(new Animated.Value(0)).current;
  const dot3 = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.sequence([
      Animated.parallel([
        Animated.timing(logoOpacity, { toValue: 1, duration: 600, useNativeDriver: true }),
        Animated.spring(logoScale, { toValue: 1, friction: 6, tension: 40, useNativeDriver: true }),
      ]),
      Animated.parallel([
        Animated.timing(tagOpacity, { toValue: 1, duration: 500, useNativeDriver: true }),
        Animated.timing(tagTranslate, { toValue: 0, duration: 500, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      ]),
    ]).start();

    const dotLoop = Animated.loop(
      Animated.stagger(160, [
        Animated.sequence([
          Animated.timing(dot1, { toValue: 1, duration: 400, useNativeDriver: true }),
          Animated.timing(dot1, { toValue: 0, duration: 400, useNativeDriver: true }),
        ]),
        Animated.sequence([
          Animated.timing(dot2, { toValue: 1, duration: 400, useNativeDriver: true }),
          Animated.timing(dot2, { toValue: 0, duration: 400, useNativeDriver: true }),
        ]),
        Animated.sequence([
          Animated.timing(dot3, { toValue: 1, duration: 400, useNativeDriver: true }),
          Animated.timing(dot3, { toValue: 0, duration: 400, useNativeDriver: true }),
        ]),
      ]),
    );
    dotLoop.start();
    return () => dotLoop.stop();
  }, []);

  useEffect(() => {
    if (loading) return;
    const t = setTimeout(() => {
      router.replace(user ? '/(tabs)' : '/login');
    }, 2200);
    return () => clearTimeout(t);
  }, [loading, user, router]);

  return (
    <View style={styles.root}>
      <View style={styles.orbTop} />
      <View style={styles.orbBottom} />

      <Animated.Image
        source={{ uri: LOGO_URL }}
        style={[styles.logo, { opacity: logoOpacity, transform: [{ scale: logoScale }] }]}
        resizeMode="contain"
        testID="splash-logo"
      />

      <Animated.Text
        style={[styles.tagline, { opacity: tagOpacity, transform: [{ translateY: tagTranslate }] }]}
        testID="splash-tagline"
      >
        Skip the Wait
      </Animated.Text>

      <Animated.Text style={[styles.sub, { opacity: tagOpacity }]}>Live queue · Real time · Anywhere</Animated.Text>

      <View style={styles.dotsRow}>
        {[dot1, dot2, dot3].map((d, i) => (
          <Animated.View
            key={i}
            style={[
              styles.dot,
              { opacity: d.interpolate({ inputRange: [0, 1], outputRange: [0.25, 1] }), transform: [{ scale: d.interpolate({ inputRange: [0, 1], outputRange: [0.8, 1.2] }) }] },
            ]}
          />
        ))}
      </View>
    </View>
  );
}

const { width, height } = Dimensions.get('window');

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: BRAND.bg, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  orbTop: {
    position: 'absolute', top: -width * 0.4, right: -width * 0.3,
    width: width * 0.8, height: width * 0.8, borderRadius: width * 0.4,
    backgroundColor: BRAND.green, opacity: 0.08,
  },
  orbBottom: {
    position: 'absolute', bottom: -width * 0.5, left: -width * 0.3,
    width: width * 0.9, height: width * 0.9, borderRadius: width * 0.45,
    backgroundColor: BRAND.yellow, opacity: 0.06,
  },
  logo: { width: width * 0.7, height: width * 0.35, marginBottom: 8 },
  tagline: { fontSize: 32, color: BRAND.yellow, fontWeight: '700', fontStyle: 'italic', letterSpacing: 0.5, textAlign: 'center' },
  sub: { fontSize: 13, color: '#A9BDF0', fontWeight: '500', letterSpacing: 3, marginTop: 16, textTransform: 'uppercase' },
  dotsRow: { flexDirection: 'row', gap: 10, position: 'absolute', bottom: height * 0.1 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: BRAND.green },
});
