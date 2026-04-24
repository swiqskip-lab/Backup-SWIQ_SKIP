import React, { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  ActivityIndicator,
  Image,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, Link } from 'expo-router';
import { useAuth } from '../auth';
import { COLORS, SPACING, RADIUS } from '../theme';
import SwiqLogo from '../components/SwiqLogo';

export default function Login() {
  const { login } = useAuth();
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onSubmit = async () => {
    const e = email.trim();
    const p = password;
    if (!e || !p) {
      setError('Please enter your email and password to continue.');
      return;
    }
    // Simple email sanity check
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) {
      setError('That email address doesn\u2019t look valid.');
      return;
    }
    if (p.length < 4) {
      setError('Your password must be at least 4 characters long.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await login(e, p);
      router.replace('/(tabs)');
    } catch (ex: any) {
      const msg = (ex?.message || '').toLowerCase();
      if (msg.includes('invalid') || msg.includes('unauthor') || msg.includes('401')) {
        setError('Email or password is incorrect. Please try again.');
      } else if (msg.includes('network') || msg.includes('failed to fetch')) {
        setError('Can\u2019t reach the server. Please check your internet and retry.');
      } else {
        setError(ex?.message || 'Sign-in failed. Please try again.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={{ flex: 1 }}
      >
        <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
          <View style={styles.header}>
            <SwiqLogo size="xl" shadow testID="login-brand-logo" />
            <Text style={styles.subtitle}>Skip the wait · Live your queue</Text>
          </View>

          <View style={styles.card}>
            <Text style={styles.cardTitle}>Welcome back</Text>
            <Text style={styles.caption}>Sign in to see your queue</Text>

            <Text style={styles.label}>EMAIL</Text>
            <TextInput
              testID="login-email-input"
              value={email}
              onChangeText={setEmail}
              style={styles.input}
              placeholder="you@example.com"
              placeholderTextColor={COLORS.textMuted}
              autoCapitalize="none"
              keyboardType="email-address"
            />

            <Text style={styles.label}>PASSWORD</Text>
            <TextInput
              testID="login-password-input"
              value={password}
              onChangeText={setPassword}
              style={styles.input}
              placeholder="••••••••"
              placeholderTextColor={COLORS.textMuted}
              secureTextEntry
            />

            {error ? <Text style={styles.error} testID="login-error">{error}</Text> : null}

            <TouchableOpacity
              testID="login-submit-button"
              style={[styles.primaryBtn, loading && { opacity: 0.7 }]}
              onPress={onSubmit}
              disabled={loading}
            >
              {loading ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryBtnText}>Sign in</Text>}
            </TouchableOpacity>

            <Link href="/forgot-password" asChild>
              <TouchableOpacity testID="login-forgot-password" style={styles.forgotBtn}>
                <Text style={styles.forgotText}>Forgot password?</Text>
              </TouchableOpacity>
            </Link>

            <Link href="/register" asChild>
              <TouchableOpacity testID="login-go-register" style={styles.linkBtn}>
                <Text style={styles.linkText}>New here? Create an account</Text>
              </TouchableOpacity>
            </Link>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.background },
  container: { padding: SPACING.lg, gap: SPACING.lg, flexGrow: 1, justifyContent: 'center' },
  header: { alignItems: 'flex-start', gap: SPACING.xs, marginBottom: SPACING.md },
  brandLogo: { width: 140, height: 64, marginLeft: -10 },
  subtitle: { fontSize: 16, color: COLORS.textMuted },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.card,
    padding: SPACING.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: SPACING.sm,
  },
  cardTitle: { fontSize: 22, fontWeight: '500', color: COLORS.textMain },
  caption: { fontSize: 14, color: COLORS.textMuted, marginBottom: SPACING.md },
  label: {
    fontSize: 11,
    letterSpacing: 1.5,
    color: COLORS.textMuted,
    marginTop: SPACING.sm,
    fontWeight: '600',
  },
  input: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.input,
    padding: SPACING.md,
    fontSize: 16,
    backgroundColor: COLORS.surface,
    color: COLORS.textMain,
    marginTop: 6,
  },
  primaryBtn: {
    backgroundColor: COLORS.primary,
    borderRadius: RADIUS.pill,
    paddingVertical: 16,
    alignItems: 'center',
    marginTop: SPACING.md,
  },
  primaryBtnText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  linkBtn: { alignItems: 'center', padding: SPACING.md },
  linkText: { color: COLORS.accent, fontSize: 14, fontWeight: '500' },
  error: { color: COLORS.statusDelayed, marginTop: SPACING.sm, fontSize: 14 },
  demoBox: {
    padding: SPACING.md,
    backgroundColor: COLORS.surfaceMuted,
    borderRadius: RADIUS.input,
    gap: 4,
  },
  demoTitle: { fontSize: 12, fontWeight: '700', color: COLORS.textMuted, letterSpacing: 1 },
  demoText: { fontSize: 12, color: COLORS.textMuted },
  forgotBtn: { alignItems: 'center', marginTop: 4, paddingVertical: 6 },
  forgotText: { fontSize: 13, color: COLORS.accent, fontWeight: '700' },
});
