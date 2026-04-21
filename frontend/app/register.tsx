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
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Link, useRouter } from 'expo-router';
import { useAuth, Role } from '../auth';
import { COLORS, SPACING, RADIUS } from '../theme';
import SwiqLogo from '../components/SwiqLogo';

export default function Register() {
  const { register } = useAuth();
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [role, setRole] = useState<Role>('customer');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onSubmit = async () => {
    if (!email || !password || !name) {
      setError('Please fill all fields');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await register(email.trim(), password, name.trim(), role);
      router.replace('/(tabs)');
    } catch (e: any) {
      setError(e.message || 'Registration failed');
    } finally {
      setLoading(false);
    }
  };

  const roles: Array<{ value: Role; label: string; hint: string }> = [
    { value: 'customer', label: 'Customer', hint: 'Book & join queues' },
    { value: 'staff', label: 'Client', hint: 'Provide service, manage queue' },
  ];

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={{ flex: 1 }}
      >
        <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
          <View style={{ alignItems: 'center', marginBottom: 8 }}>
            <SwiqLogo size="lg" shadow testID="register-brand-logo" />
          </View>
          <Text style={styles.brand}>Create account</Text>
          <Text style={styles.subtitle}>Join SWIQ — skip the wait</Text>

          <View style={styles.card}>
            <Text style={styles.label}>FULL NAME</Text>
            <TextInput
              testID="register-name-input"
              value={name}
              onChangeText={setName}
              style={styles.input}
              placeholder="Your name"
              placeholderTextColor={COLORS.textMuted}
            />

            <Text style={styles.label}>EMAIL</Text>
            <TextInput
              testID="register-email-input"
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
              testID="register-password-input"
              value={password}
              onChangeText={setPassword}
              style={styles.input}
              placeholder="Minimum 6 characters"
              placeholderTextColor={COLORS.textMuted}
              secureTextEntry
            />

            <Text style={styles.label}>I AM A</Text>
            <View style={styles.roleRow}>
              {roles.map((r) => (
                <TouchableOpacity
                  key={r.value}
                  testID={`register-role-${r.value}`}
                  onPress={() => setRole(r.value)}
                  style={[styles.rolePill, role === r.value && styles.rolePillActive]}
                >
                  <Text style={[styles.rolePillText, role === r.value && styles.rolePillTextActive]}>
                    {r.label}
                  </Text>
                  <Text style={[styles.rolePillHint, role === r.value && { color: 'rgba(255,255,255,0.85)' }]}>
                    {r.hint}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            {error ? <Text style={styles.error}>{error}</Text> : null}

            <TouchableOpacity
              testID="register-submit-button"
              style={[styles.primaryBtn, loading && { opacity: 0.7 }]}
              onPress={onSubmit}
              disabled={loading}
            >
              {loading ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <Text style={styles.primaryBtnText}>Create account</Text>
              )}
            </TouchableOpacity>

            <Link href="/login" asChild>
              <TouchableOpacity testID="register-go-login" style={styles.linkBtn}>
                <Text style={styles.linkText}>Already have an account? Sign in</Text>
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
  container: { padding: SPACING.lg, gap: SPACING.md, flexGrow: 1, justifyContent: 'center' },
  brand: { fontSize: 32, fontWeight: '300', color: COLORS.primary, letterSpacing: -1 },
  subtitle: { fontSize: 14, color: COLORS.textMuted, marginBottom: SPACING.md },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.card,
    padding: SPACING.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: SPACING.sm,
  },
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
  roleRow: { flexDirection: 'row', gap: SPACING.sm, marginTop: 6 },
  rolePill: {
    paddingHorizontal: SPACING.md,
    paddingVertical: 10,
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surfaceMuted,
  },
  rolePillActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  rolePillText: { color: COLORS.primary, textTransform: 'capitalize', fontSize: 14, fontWeight: '700' },
  rolePillHint: { color: COLORS.textMuted, fontSize: 10, marginTop: 2, textAlign: 'center' },
  rolePillTextActive: { color: '#fff' },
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
});
