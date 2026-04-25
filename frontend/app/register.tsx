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
import { useAuth, Role, BACKEND } from '../auth';
import { COLORS, SPACING, RADIUS } from '../theme';
import SwiqLogo from '../components/SwiqLogo';
import {
  createUserWithEmailAndPassword,
  updateProfile,
} from 'firebase/auth';
import { doc, setDoc, serverTimestamp } from 'firebase/firestore';
import { firebaseAuth, firestoreDb } from '../firebase';

export default function Register() {
  const { register, loginWithToken } = useAuth() as any;
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [role, setRole] = useState<Role>('customer');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onSubmit = async () => {
    const e = email.trim();
    const n = name.trim();
    if (!n || !e || !password) { setError('Please fill all fields.'); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) { setError('That email address doesn\u2019t look valid.'); return; }
    if (password.length < 6) { setError('Your password must be at least 6 characters long.'); return; }

    setLoading(true);
    setError(null);

    // For "Customer" sign-ups, use Firebase Auth + Firestore.
    // For "Client/Staff" sign-ups, keep using the existing backend register (admin
    // approves them, sets service_id, etc.) — Firebase isn't appropriate there.
    if (role === 'customer') {
      try {
        const cred = await createUserWithEmailAndPassword(firebaseAuth, e, password);
        try {
          await updateProfile(cred.user, { displayName: n });
        } catch { /* non-fatal */ }
        // Write Firestore /users/{uid}
        try {
          await setDoc(doc(firestoreDb, 'users', cred.user.uid), {
            uid: cred.user.uid,
            name: n,
            email: e,
            authProvider: 'password',
            createdAt: serverTimestamp(),
          });
        } catch (fsErr: any) {
          // eslint-disable-next-line no-console
          console.log('[firestore user write failed]', fsErr?.code || fsErr?.message);
        }
        // Bridge to backend JWT
        const idToken = await cred.user.getIdToken();
        const res = await fetch(`${BACKEND}/api/auth/firebase-bridge`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id_token: idToken, name: n, auth_provider: 'password' }),
        });
        const j = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(j?.detail || 'Sign-up bridge failed.');
        if (j?.access_token && typeof loginWithToken === 'function') {
          await loginWithToken(j.access_token, j.user);
        }
        router.replace('/(tabs)');
      } catch (ex: any) {
        const code = ex?.code || '';
        if (code === 'auth/email-already-in-use') {
          setError('An account with this email already exists. Please sign in instead.');
        } else if (code === 'auth/weak-password') {
          setError('That password is too weak. Try a stronger one (6+ characters).');
        } else if (code === 'auth/invalid-email') {
          setError('That email address looks invalid.');
        } else if ((ex?.message || '').toLowerCase().includes('network')) {
          setError('Can\u2019t reach the server. Check your connection.');
        } else {
          setError(ex?.message || 'Sign-up failed. Please try again.');
        }
      } finally { setLoading(false); }
      return;
    }

    // Staff/client path → legacy backend register (unchanged)
    try {
      await register(e, password, n, role);
      router.replace('/(tabs)');
    } catch (ex: any) {
      setError(ex?.message || 'Registration failed.');
    } finally { setLoading(false); }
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
