import React, { useState } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, TextInput, ActivityIndicator,
  KeyboardAvoidingView, Platform, ScrollView,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { BACKEND, useAuth } from '../auth';
import { COLORS, SPACING, RADIUS } from '../theme';
import { sendPasswordResetEmail } from 'firebase/auth';
import { firebaseAuth } from '../firebase';

type Stage = 'email' | 'sent' | 'code' | 'done';

export default function ForgotPassword() {
  const router = useRouter();
  const { loginWithToken } = useAuth() as any;

  const [stage, setStage] = useState<Stage>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [newPw, setNewPw] = useState('');
  const [newPw2, setNewPw2] = useState('');
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  const sendCode = async () => {
    const e = email.trim().toLowerCase();
    if (!EMAIL_RE.test(e)) { setErr('Please enter a valid email address.'); return; }
    setLoading(true); setErr(null); setMsg(null);
    try {
      const res = await fetch(`${BACKEND}/api/auth/forgot-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: e }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j?.detail || 'Could not send reset code.');
      setEmail(e);
      setStage('code');
      setMsg('If an account exists for that email, a 6-digit reset code has been sent. Check your inbox (or the server console, since emails are mocked during development).');
    } catch (ex: any) {
      setErr(ex?.message || 'Could not send reset code.');
    } finally { setLoading(false); }
  };

  const submitReset = async () => {
    setErr(null); setMsg(null);
    if (!/^\d{6}$/.test(code.trim())) { setErr('Enter the 6-digit code from your email.'); return; }
    if (newPw.length < 6) { setErr('Your new password must be at least 6 characters.'); return; }
    if (newPw !== newPw2) { setErr('Passwords do not match.'); return; }
    setLoading(true);
    try {
      const res = await fetch(`${BACKEND}/api/auth/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, code: code.trim(), new_password: newPw }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j?.detail || 'Reset failed.');
      // Auto sign-in if auth context exposes a helper
      if (j?.access_token && typeof loginWithToken === 'function') {
        try { await loginWithToken(j.access_token, j.user); } catch {}
      }
      setStage('done');
    } catch (ex: any) {
      setErr(ex?.message || 'Reset failed.');
    } finally { setLoading(false); }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={{ flex: 1 }}
      >
        <View style={styles.head}>
          <TouchableOpacity
            onPress={() => (stage === 'email' ? router.back() : setStage('email'))}
            style={styles.backBtn}
            testID="fp-back"
          >
            <Ionicons name="arrow-back" size={20} color={COLORS.primary} />
          </TouchableOpacity>
          <Text style={styles.title}>Reset your password</Text>
        </View>

        <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
          {stage === 'email' && (
            <View style={styles.card}>
              <View style={[styles.iconBig, { backgroundColor: COLORS.accent + '1A' }]}>
                <Ionicons name="mail-outline" size={28} color={COLORS.accent} />
              </View>
              <Text style={styles.h1}>Forgot your password?</Text>
              <Text style={styles.sub}>
                Enter the email address linked to your SWIQ account and we&apos;ll send you a 6-digit
                reset code.
              </Text>
              <Text style={styles.label}>EMAIL</Text>
              <TextInput
                testID="fp-email"
                value={email}
                onChangeText={setEmail}
                placeholder="you@example.com"
                placeholderTextColor={COLORS.textMuted}
                autoCapitalize="none"
                keyboardType="email-address"
                style={styles.input}
                autoFocus
              />
              {err ? <Text style={styles.err}>{err}</Text> : null}
              <TouchableOpacity
                testID="fp-send"
                onPress={sendCode}
                disabled={loading}
                style={[styles.cta, loading && { opacity: 0.7 }]}
              >
                {loading ? <ActivityIndicator color="#fff" /> : (
                  <>
                    <Ionicons name="send" size={16} color="#fff" />
                    <Text style={styles.ctaText}>Send reset code</Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          )}

          {stage === 'sent' && (
            <View style={styles.card}>
              <View style={[styles.iconBig, { backgroundColor: COLORS.statusRunning + '1A' }]}>
                <Ionicons name="mail-unread-outline" size={32} color={COLORS.statusRunning} />
              </View>
              <Text style={styles.h1}>Check your email</Text>
              <Text style={styles.sub}>
                We sent a password reset link to <Text style={{ fontWeight: '800' }}>{email}</Text>.
                Tap the link from your inbox, choose a new password, then return here to sign in.
              </Text>
              {msg ? <Text style={styles.info}>{msg}</Text> : null}
              <TouchableOpacity
                testID="fp-back-to-login"
                onPress={() => router.replace('/login')}
                style={styles.cta}
              >
                <Ionicons name="log-in-outline" size={16} color="#fff" />
                <Text style={styles.ctaText}>Back to sign in</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={sendCode} disabled={loading} style={styles.resend} testID="fp-resend-link">
                <Text style={styles.resendText}>Didn&apos;t get the email? Resend</Text>
              </TouchableOpacity>
            </View>
          )}

          {stage === 'code' && (
            <View style={styles.card}>
              <View style={[styles.iconBig, { backgroundColor: COLORS.statusPaused + '1A' }]}>
                <Ionicons name="keypad-outline" size={28} color={COLORS.statusPaused} />
              </View>
              <Text style={styles.h1}>Enter your reset code</Text>
              <Text style={styles.sub}>We sent a 6-digit code to <Text style={{ fontWeight: '800' }}>{email}</Text>. It expires in 15 minutes.</Text>
              {msg ? <Text style={styles.info}>{msg}</Text> : null}

              <Text style={styles.label}>6-DIGIT CODE</Text>
              <TextInput
                testID="fp-code"
                value={code}
                onChangeText={(t) => setCode(t.replace(/\D/g, '').slice(0, 6))}
                placeholder="123456"
                placeholderTextColor={COLORS.textMuted}
                keyboardType="number-pad"
                maxLength={6}
                style={[styles.input, styles.inputCode]}
                autoFocus
              />

              <Text style={styles.label}>NEW PASSWORD</Text>
              <TextInput
                testID="fp-pw1"
                value={newPw}
                onChangeText={setNewPw}
                placeholder="At least 6 characters"
                placeholderTextColor={COLORS.textMuted}
                secureTextEntry
                style={styles.input}
              />

              <Text style={styles.label}>CONFIRM NEW PASSWORD</Text>
              <TextInput
                testID="fp-pw2"
                value={newPw2}
                onChangeText={setNewPw2}
                placeholder="Re-enter password"
                placeholderTextColor={COLORS.textMuted}
                secureTextEntry
                style={styles.input}
              />

              {err ? <Text style={styles.err}>{err}</Text> : null}

              <TouchableOpacity
                testID="fp-reset"
                onPress={submitReset}
                disabled={loading}
                style={[styles.cta, loading && { opacity: 0.7 }]}
              >
                {loading ? <ActivityIndicator color="#fff" /> : (
                  <>
                    <Ionicons name="lock-open-outline" size={16} color="#fff" />
                    <Text style={styles.ctaText}>Reset password</Text>
                  </>
                )}
              </TouchableOpacity>

              <TouchableOpacity onPress={sendCode} disabled={loading} style={styles.resend} testID="fp-resend">
                <Text style={styles.resendText}>Didn&apos;t get the code? Resend</Text>
              </TouchableOpacity>
            </View>
          )}

          {stage === 'done' && (
            <View style={styles.card}>
              <View style={[styles.iconBig, { backgroundColor: COLORS.statusRunning + '1A' }]}>
                <Ionicons name="checkmark-circle" size={40} color={COLORS.statusRunning} />
              </View>
              <Text style={styles.h1}>All done 🎉</Text>
              <Text style={styles.sub}>Your password has been reset. You can now sign in with your new password.</Text>
              <TouchableOpacity
                testID="fp-to-login"
                onPress={() => router.replace('/login')}
                style={styles.cta}
              >
                <Ionicons name="log-in-outline" size={16} color="#fff" />
                <Text style={styles.ctaText}>Back to sign in</Text>
              </TouchableOpacity>
            </View>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.background },
  head: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, padding: SPACING.md, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  backBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: COLORS.surface, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: COLORS.border },
  title: { fontSize: 17, fontWeight: '700', color: COLORS.primary },
  container: { padding: SPACING.lg, gap: SPACING.md, paddingBottom: SPACING.xl * 2 },
  card: { padding: SPACING.lg, backgroundColor: COLORS.surface, borderRadius: RADIUS.card, borderWidth: 1, borderColor: COLORS.border, gap: SPACING.sm },
  iconBig: { width: 64, height: 64, borderRadius: 20, alignItems: 'center', justifyContent: 'center', alignSelf: 'flex-start', marginBottom: 4 },
  h1: { fontSize: 22, fontWeight: '800', color: COLORS.primary, letterSpacing: -0.3 },
  sub: { fontSize: 13, color: COLORS.textMuted, lineHeight: 19 },
  info: { fontSize: 12, color: COLORS.accent, backgroundColor: COLORS.accent + '14', padding: 10, borderRadius: RADIUS.input },
  err: { color: COLORS.statusDelayed, fontSize: 13, fontWeight: '600' },
  label: { fontSize: 10, letterSpacing: 1.6, fontWeight: '800', color: COLORS.textMuted, marginTop: 6 },
  input: { backgroundColor: COLORS.surfaceMuted, borderRadius: RADIUS.input, paddingHorizontal: 14, paddingVertical: 12, fontSize: 15, color: COLORS.textMain, borderWidth: 1, borderColor: COLORS.border },
  inputCode: { fontSize: 26, fontWeight: '800', letterSpacing: 12, textAlign: 'center' },
  cta: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 8, paddingVertical: 14, borderRadius: RADIUS.input, backgroundColor: COLORS.primary },
  ctaText: { color: '#fff', fontWeight: '800', fontSize: 15 },
  resend: { alignItems: 'center', paddingVertical: 10 },
  resendText: { color: COLORS.accent, fontWeight: '700', fontSize: 13 },
});
