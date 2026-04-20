import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, ActivityIndicator, RefreshControl } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from 'expo-router';
import { apiRequest, useAuth } from '../../auth';
import { COLORS, SPACING, RADIUS } from '../../theme';

interface Appointment {
  appointment_id: string;
  service_id: string;
  user_name: string;
  status: string;
  queue_number: number;
  booked_at: string;
}

export default function History() {
  const { token } = useAuth();
  const [items, setItems] = useState<Appointment[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await apiRequest('/appointments/mine', { method: 'GET' }, token);
      setItems(r);
    } catch {}
    setLoading(false);
    setRefreshing(false);
  }, [token]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const statusStyle = (s: string) => {
    if (s === 'waiting') return { bg: COLORS.statusPausedBg, fg: COLORS.statusPaused };
    if (s === 'serving') return { bg: COLORS.statusRunningBg, fg: COLORS.statusRunning };
    if (s === 'done') return { bg: COLORS.surfaceMuted, fg: COLORS.textMuted };
    return { bg: COLORS.statusDelayedBg, fg: COLORS.statusDelayed };
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.center}><ActivityIndicator size="large" color={COLORS.primary} /></View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView
        contentContainerStyle={styles.container}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} />}
      >
        <Text style={styles.title}>History</Text>
        <Text style={styles.subtitle}>All your appointments</Text>

        {items.length === 0 ? (
          <View style={styles.emptyBox}>
            <Text style={styles.emptyText}>No appointments yet</Text>
          </View>
        ) : (
          items.map((a) => {
            const st = statusStyle(a.status);
            return (
              <View key={a.appointment_id} style={styles.card} testID={`appt-${a.appointment_id}`}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.token}>Token #{a.queue_number}</Text>
                  <Text style={styles.dateText}>
                    {new Date(a.booked_at).toLocaleString()}
                  </Text>
                </View>
                <View style={[styles.badge, { backgroundColor: st.bg }]}>
                  <Text style={[styles.badgeText, { color: st.fg }]}>{a.status}</Text>
                </View>
              </View>
            );
          })
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.background },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  container: { padding: SPACING.lg, gap: SPACING.md, paddingBottom: SPACING.xl * 2 },
  title: { fontSize: 28, fontWeight: '400', color: COLORS.primary, letterSpacing: -0.5 },
  subtitle: { fontSize: 14, color: COLORS.textMuted, marginBottom: SPACING.md },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    padding: SPACING.md,
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.input,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  token: { fontSize: 16, fontWeight: '600', color: COLORS.textMain },
  dateText: { fontSize: 12, color: COLORS.textMuted, marginTop: 2 },
  badge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: RADIUS.pill },
  badgeText: { fontSize: 11, fontWeight: '600', textTransform: 'capitalize' },
  emptyBox: { padding: SPACING.xl, alignItems: 'center' },
  emptyText: { color: COLORS.textMuted },
});
