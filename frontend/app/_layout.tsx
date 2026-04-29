import React from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Stack, useRouter, useSegments } from 'expo-router';
import { AuthProvider, useAuth } from '../auth';
import { ActivityIndicator, View } from 'react-native';
import { COLORS } from '../theme';
import { NotificationsProvider } from '../components/NotificationsProvider';
import Constants from 'expo-constants';
import { refreshServerToday } from '../utils/time';

const BACKEND_URL =
  process.env.EXPO_PUBLIC_BACKEND_URL ||
  process.env.EXPO_BACKEND_URL ||
  (Constants.expoConfig?.extra as any)?.EXPO_BACKEND_URL ||
  '';

// Fetch server time once at app start + every 5 minutes so all calendars
// share the SAME "today" (server's date in service timezone). Falls back
// silently to device-local date on network errors.
function ServerTimeSyncer() {
  React.useEffect(() => {
    let cancelled = false;
    const tick = () => {
      if (!cancelled && BACKEND_URL) refreshServerToday(BACKEND_URL);
    };
    tick();
    const id = setInterval(tick, 5 * 60 * 1000);
    return () => { cancelled = true; clearInterval(id); };
  }, []);
  return null;
}

function AuthGate({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const router = useRouter();
  const segments = useSegments();

  React.useEffect(() => {
    if (loading) return;
    const top = segments[0] as string | undefined;
    const inAuthGroup = top === 'login' || top === 'register' || top === 'forgot-password';
    const onSplash = top === 'splash';
    if (onSplash) return;

    if (!user && !inAuthGroup) {
      router.replace('/login');
      return;
    }
    if (user && inAuthGroup) {
      // Post-auth landing depends on role
      if (user.role === 'admin') router.replace('/admin');
      else if (user.role === 'staff') router.replace('/staff');
      else router.replace('/(tabs)');
      return;
    }
    // If an admin somehow lands on customer tabs, push them to admin
    if (user && user.role === 'admin' && top === '(tabs)') {
      router.replace('/admin');
    }
    // If a customer lands on /admin, kick them back
    if (user && user.role !== 'admin' && top === 'admin') {
      router.replace(user.role === 'staff' ? '/staff' : '/(tabs)');
    }
  }, [user, loading, segments]);

  if (loading && segments[0] !== 'splash') {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.background }}>
        <ActivityIndicator size="large" color={COLORS.primary} />
      </View>
    );
  }
  return <>{children}</>;
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <AuthProvider>
        <NotificationsProvider>
          <ServerTimeSyncer />
          <AuthGate>
            <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: COLORS.background } }}>
              <Stack.Screen name="splash" options={{ animation: 'fade' }} />
              <Stack.Screen name="(tabs)" />
              <Stack.Screen name="admin" />
              <Stack.Screen name="login" />
              <Stack.Screen name="register" />
              <Stack.Screen name="service/[id]" options={{ presentation: 'card' }} />
              <Stack.Screen name="notifications" options={{ presentation: 'card' }} />
              <Stack.Screen name="subscription" options={{ presentation: 'card' }} />
            </Stack>
          </AuthGate>
        </NotificationsProvider>
      </AuthProvider>
    </SafeAreaProvider>
  );
}
