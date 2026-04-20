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

export default function Login() {
  const { login } = useAuth();
  const router = useRouter();
  const [email, setEmail] = useState('demo@queuelive.com');
  const [password, setPassword] = useState('demo123');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onSubmit = async () => {
    setLoading(true);
    setError(null);
    try {
      await login(email.trim(), password);
      router.replace('/(tabs)');
    } catch (e: any) {
      setError(e.message || 'Login failed');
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
            <Image
              source={{ uri: 'https://customer-assets.emergentagent.com/job_wait-status-live/artifacts/jv0eekfk_ChatGPT%20Image%20Apr%2020%2C%202026%2C%2006_30_11%20PM.png' }}
              style={styles.brandLogo}
              resizeMode="contain"
            />
            <Text style={styles.subtitle}>Skip the wait · Your live queue, anywhere.</Text>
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

            <Link href="/register" asChild>
              <TouchableOpacity testID="login-go-register" style={styles.linkBtn}>
                <Text style={styles.linkText}>New here? Create an account</Text>
              </TouchableOpacity>
            </Link>
          </View>

          <View style={styles.demoBox}>
            <Text style={styles.demoTitle}>Demo accounts</Text>
            <Text style={styles.demoText}>Customer: demo@queuelive.com / demo123</Text>
            <Text style={styles.demoText}>Doctor: doctor@queuelive.com / doctor123</Text>
            <Text style={styles.demoText}>Stylist: stylist@queuelive.com / stylist123</Text>
            <Text style={styles.demoText}>Admin: admin@queuelive.com / admin123</Text>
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
});
