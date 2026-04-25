import React from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Stack, useRouter, useSegments } from 'expo-router';
import { AuthProvider, useAuth } from '../auth';
import { ActivityIndicator, View } from 'react-native';
import { COLORS } from '../theme';
import { NotificationsProvider } from '../components/NotificationsProvider';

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
