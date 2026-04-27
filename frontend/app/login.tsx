import React, { useEffect, useState } from 'react';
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
import { useAuth, BACKEND } from '../auth';
import { COLORS, SPACING, RADIUS } from '../theme';
import SwiqLogo from '../components/SwiqLogo';
import {
  signInWithEmailAndPassword,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithCredential,
} from 'firebase/auth';
import { firebaseAuth } from '../firebase';

// Web Client ID from google-services.json (oauth_client.client_type == 3 entry).
// Used for native Google Sign-In to obtain an idToken that Firebase will accept
// via signInWithCredential(GoogleAuthProvider.credential(idToken)).
const GOOGLE_WEB_CLIENT_ID =
  '929824695504-qpred0bhjc9ndgoq11ss1c42v7eb9keh.apps.googleusercontent.com';

// Native Google Sign-In is loaded lazily so the web bundle never tries to import
// the Android/iOS native module (which has no web shim).
let GoogleSigninModule: any = null;
let googleSigninConfigured = false;
async function loadAndConfigureGoogleSignin() {
  if (Platform.OS === 'web') return null;
  if (!GoogleSigninModule) {
    GoogleSigninModule = await import('@react-native-google-signin/google-signin');
  }
  if (!googleSigninConfigured) {
    GoogleSigninModule.GoogleSignin.configure({
      webClientId: GOOGLE_WEB_CLIENT_ID,
      offlineAccess: false,
    });
    googleSigninConfigured = true;
  }
  return GoogleSigninModule;
}

export default function Login() {
  const { login, loginWithToken } = useAuth() as any;
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // ========= GOOGLE OAUTH CALLBACK HANDLER =========
  // After Emergent OAuth, the user lands back at /login#session_id=<sid>.
  // Detect the fragment, exchange for our JWT, and sign in.
  // REMINDER: DO NOT HARDCODE THE URL, OR ADD ANY FALLBACKS OR REDIRECT URLS, THIS BREAKS THE AUTH
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    // @ts-ignore - web only
    const hash: string = (typeof window !== 'undefined' && window.location?.hash) || '';
    const m = hash.match(/session_id=([^&]+)/);
    if (!m) return;
    const sid = decodeURIComponent(m[1]);
    // Clean the fragment so a refresh doesn't re-trigger
    try {
      // @ts-ignore
      window.history.replaceState({}, document.title, window.location.pathname + window.location.search);
    } catch {}
    (async () => {
      setGoogleLoading(true);
      setError(null);
      try {
        const res = await fetch(`${BACKEND}/api/auth/google/session`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ session_id: sid }),
        });
        const j = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(j?.detail || 'Google sign-in failed.');
        if (j?.access_token && typeof loginWithToken === 'function') {
          await loginWithToken(j.access_token, j.user);
          router.replace('/(tabs)');
        } else {
          throw new Error('Google sign-in returned an empty response.');
        }
      } catch (ex: any) {
        setError(ex?.message || 'Google sign-in failed.');
      } finally {
        setGoogleLoading(false);
      }
    })();
  }, []);

  const onGoogle = async () => {
    setError(null);
    setGoogleLoading(true);
    try {
      let idToken: string;
      let displayName = '';

      if (Platform.OS === 'web') {
        // Web: Firebase popup flow (works in dev preview / web build)
        const provider = new GoogleAuthProvider();
        const cred = await signInWithPopup(firebaseAuth, provider);
        idToken = await cred.user.getIdToken();
        displayName = cred.user.displayName || '';
      } else {
        // Native (Android/iOS): @react-native-google-signin
        // 1. Trigger native Google Sign-In modal → idToken
        // 2. Pass idToken to Firebase via signInWithCredential(GoogleAuthProvider.credential(idToken))
        // 3. Then bridge to backend for our own JWT
        const mod = await loadAndConfigureGoogleSignin();
        if (!mod) throw new Error('Google Sign-In is not available on this build.');
        const { GoogleSignin } = mod;
        // Make sure Play Services are present (Android only — silently passes on iOS)
        try { await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true }); } catch {}
        // Some users may already be signed-in from a previous session — clear so the picker shows
        try { await GoogleSignin.signOut(); } catch {}
        const result: any = await GoogleSignin.signIn();
        // Library v16+ wraps result in { type: 'success', data: {...} }; older versions return the object flat
        const data = result?.data ?? result;
        const nativeIdToken: string | undefined = data?.idToken;
        const userInfo = data?.user || {};
        if (!nativeIdToken) {
          throw new Error('Google did not return an ID token. Please try again.');
        }
        // Hand the idToken to Firebase
        const credential = GoogleAuthProvider.credential(nativeIdToken);
        const fbCred = await signInWithCredential(firebaseAuth, credential);
        idToken = await fbCred.user.getIdToken();
        displayName = fbCred.user.displayName || userInfo?.name || '';
      }

      // Bridge Firebase ID token to our backend for our own JWT
      const res = await fetch(`${BACKEND}/api/auth/firebase-bridge`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id_token: idToken,
          name: displayName,
          auth_provider: 'google.com',
        }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j?.detail || 'Google sign-in bridge failed.');
      if (j?.access_token && typeof loginWithToken === 'function') {
        await loginWithToken(j.access_token, j.user);
        router.replace('/(tabs)');
      }
    } catch (ex: any) {
      // eslint-disable-next-line no-console
      console.log('[google signin]', ex?.code || ex?.message);
      const code = ex?.code || '';
      // statusCodes from @react-native-google-signin
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request' ||
          code === 'SIGN_IN_CANCELLED' || code === '12501') {
        // User aborted — silent
      } else if (code === 'auth/unauthorized-domain') {
        setError('This domain is not authorised in Firebase Console. Add it under Authentication → Settings → Authorised domains.');
      } else if (code === 'PLAY_SERVICES_NOT_AVAILABLE') {
        setError('Google Play Services are not available on this device.');
      } else if (code === 'DEVELOPER_ERROR' || code === '10') {
        setError('Google Sign-In configuration error. The SHA-1 fingerprint of this build is not registered in Firebase. Please rebuild the APK after updating Firebase.');
      } else {
        setError(ex?.message || 'Could not sign in with Google.');
      }
    } finally {
      setGoogleLoading(false);
    }
  };

  const onApple = () => {
    setError(null);
    // Apple Sign-In requires Apple Developer credentials + EAS native build (won't work in Expo Go / web preview).
    // Show a graceful "soon" message so users see the option but get clear feedback.
    if (Platform.OS === 'web') {
      // Web preview — no Apple JS auth wired.
      // eslint-disable-next-line no-alert, @typescript-eslint/no-unused-expressions
      typeof window !== 'undefined' && window.alert
        ? window.alert('Sign in with Apple is coming soon on iOS. Please use email or Google for now.')
        : setError('Apple Sign-In is coming soon. Please use email or Google for now.');
    } else {
      setError('Apple Sign-In is coming soon on iOS. Please use email or Google for now.');
    }
  };

  const onSubmit = async () => {
    const e = email.trim();
    const p = password;
    if (!e || !p) {
      setError('Please enter your email and password to continue.');
      return;
    }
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
      // Try Firebase Email/Password first; fall back to existing JWT login if Firebase rejects.
      try {
        const cred = await signInWithEmailAndPassword(firebaseAuth, e, p);
        const idToken = await cred.user.getIdToken();
        const res = await fetch(`${BACKEND}/api/auth/firebase-bridge`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id_token: idToken, name: cred.user.displayName || '', auth_provider: 'password' }),
        });
        const j = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(j?.detail || 'Sign-in bridge failed.');
        if (j?.access_token && typeof loginWithToken === 'function') {
          await loginWithToken(j.access_token, j.user);
          router.replace('/(tabs)');
          return;
        }
      } catch (fbErr: any) {
        // Firebase failed (account may exist only in legacy backend). Fall back to JWT login.
        // eslint-disable-next-line no-console
        console.log('[firebase signin fallback]', fbErr?.code || fbErr?.message);
      }
      await login(e, p);
      router.replace('/(tabs)');
    } catch (ex: any) {
      const msg = (ex?.message || '').toLowerCase();
      if (msg.includes('invalid') || msg.includes('unauthor') || msg.includes('401') || msg.includes('credential')) {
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
              disabled={loading || googleLoading}
            >
              {loading ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryBtnText}>Sign in</Text>}
            </TouchableOpacity>

            {/* Divider */}
            <View style={styles.dividerRow}>
              <View style={styles.dividerLine} />
              <Text style={styles.dividerText}>OR</Text>
              <View style={styles.dividerLine} />
            </View>

            <TouchableOpacity
              testID="login-google-btn"
              onPress={onGoogle}
              disabled={loading || googleLoading}
              style={[styles.googleBtn, (loading || googleLoading) && { opacity: 0.7 }]}
              activeOpacity={0.75}
            >
              {googleLoading ? (
                <ActivityIndicator color={COLORS.primary} />
              ) : (
                <>
                  <View style={styles.googleIcon}>
                    <Text style={styles.googleG}>G</Text>
                  </View>
                  <Text style={styles.googleText}>Continue with Google</Text>
                </>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              testID="login-apple-btn"
              onPress={onApple}
              disabled={loading || googleLoading}
              style={[styles.appleBtn, (loading || googleLoading) && { opacity: 0.7 }]}
              activeOpacity={0.75}
            >
              <Text style={styles.appleLogo}>{'\uF8FF'}</Text>
              <Text style={styles.appleText}>Continue with Apple</Text>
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
  dividerRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginVertical: 6 },
  dividerLine: { flex: 1, height: 1, backgroundColor: COLORS.border },
  dividerText: { fontSize: 11, color: COLORS.textMuted, fontWeight: '700', letterSpacing: 1.2 },
  googleBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    gap: 10, paddingVertical: 13, borderRadius: RADIUS.input,
    backgroundColor: COLORS.surface, borderWidth: 1.5, borderColor: COLORS.border,
  },
  googleIcon: {
    width: 22, height: 22, borderRadius: 11,
    backgroundColor: '#fff', borderWidth: 1, borderColor: '#E5E5E5',
    alignItems: 'center', justifyContent: 'center',
  },
  googleG: { color: '#4285F4', fontWeight: '900', fontSize: 14, fontFamily: Platform.select({ ios: 'System', default: undefined }) },
  googleText: { color: COLORS.primary, fontSize: 15, fontWeight: '700' },
  appleBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    gap: 10, paddingVertical: 13, borderRadius: RADIUS.input,
    backgroundColor: '#000',
  },
  appleLogo: { color: '#fff', fontSize: 18 },
  appleText: { color: '#fff', fontSize: 15, fontWeight: '700' },
});
