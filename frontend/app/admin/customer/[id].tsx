import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, ActivityIndicator, TouchableOpacity, RefreshControl } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter, useFocusEffect } from 'expo-router';
import { apiRequest, useAuth } from '../../../auth';
import { COLORS, SPACING, RADIUS } from '../../../theme';
import { to12h, prettyDate } from '../../../utils/time';

type TabKey = 'active' | 'completed' | 'cancelled';

const TABS: { key: TabKey; label: string; color: string }[] = [
  { key: 'active', label: 'Active', color: COLORS.accent },
  { key: 'completed', label: 'Completed', color: COLORS.statusRunning },
  { key: 'cancelled', label: 'Cancelled', color: COLORS.statusDelayed },
];

export default function AdminCustomerDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { token } = useAuth();
  const router = useRouter();
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [tab, setTab] = useState<TabKey>('active');

  const load = useCallback(async () => {
    if (!id) return;
    try {
      const res = await apiRequest(`/admin/customers/${id}/overview`, { method: 'GET' }, token);
      setData(res);
    } catch (e: any) {
      console.log('customer overview err', e.message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [id, token]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  if (loading) {
    return <SafeAreaView style={styles.safe}><View style={styles.center}><ActivityIndicator color={COLORS.primary} /></View></SafeAreaView>;
  }
  if (!data) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.center}><Text style={styles.err}>Customer not found.</Text></View>
      </SafeAreaView>
    );
  }

  const u = data.user || {};
  const t = data.totals || {};
  const list = data[tab] || [];

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.head}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn} testID="admin-cust-back">
          <Ionicons name="arrow-back" size={20} color={COLORS.primary} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.title} numberOfLines={1}>{u.name || 'Customer'}</Text>
          <Text style={styles.sub} numberOfLines={1}>{u.email}</Text>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={styles.container}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} />}
      >
        {/* Profile card */}
        <View style={styles.card}>
          <View style={styles.avatar}><Text style={styles.avatarText}>{(u.name || '?')[0]?.toUpperCase()}</Text></View>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={styles.profName}>{u.name}</Text>
            <Text style={styles.profMeta}>{u.email}</Text>
            {u.phone ? <Text style={styles.profMeta}>📞 {u.phone}</Text> : null}
            {u.address ? <Text style={styles.profMeta} numberOfLines={2}>📍 {u.address}</Text> : null}
          </View>
        </View>

        {/* Totals */}
        <View style={styles.statRow}>
          <StatTile label="ALL" value={t.all ?? 0} color={COLORS.accent} />
          <StatTile label="ACTIVE" value={t.active ?? 0} color={COLORS.accent} />
          <StatTile label="DONE" value={t.completed ?? 0} color={COLORS.statusRunning} />
          <StatTile label="CANCEL" value={t.cancelled ?? 0} color={COLORS.statusDelayed} />
        </View>

        {/* Tabs */}
        <View style={styles.tabRow}>
          {TABS.map((tb) => {
            const isActive = tab === tb.key;
            const count = tb.key === 'active' ? t.active : tb.key === 'completed' ? t.completed : t.cancelled;
            return (
              <TouchableOpacity
                key={tb.key}
                testID={`cust-tab-${tb.key}`}
                onPress={() => setTab(tb.key)}
                style={[styles.tab, isActive && { backgroundColor: tb.color, borderColor: tb.color }]}
              >
                <Text style={[styles.tabText, isActive && { color: '#fff' }]}>{tb.label}</Text>
                <View style={[styles.tabCount, isActive && { backgroundColor: 'rgba(255,255,255,0.2)' }]}>
                  <Text style={[styles.tabCountText, isActive && { color: '#fff' }]}>{count ?? 0}</Text>
                </View>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* Appointment list */}
        {list.length === 0 ? (
          <View style={styles.empty}><Text style={styles.emptyText}>No {tab} appointments.</Text></View>
        ) : list.map((a: any) => (
          <TouchableOpacity
            key={a.appointment_id}
            style={styles.apptCard}
            onPress={() => router.push(`/admin/client/${a.service_id}`)}
            testID={`cust-appt-${a.appointment_id}`}
          >
            <View style={styles.apptHead}>
              <View style={{ flex: 1 }}>
                <Text style={styles.apptSvc} numberOfLines={1}>{a.service_name}</Text>
                <Text style={styles.apptSub} numberOfLines={1}>
                  {a.provider_name || ''} · {(a.service_category || '').toUpperCase()}
                </Text>
              </View>
              <Text style={styles.apptToken}>#{a.queue_number ?? '-'}</Text>
            </View>
            <View style={styles.apptMeta}>
              <View style={styles.metaPill}>
                <Ionicons name="calendar-outline" size={12} color={COLORS.textMuted} />
                <Text style={styles.metaText}>{prettyDate(a.scheduled_date) || '—'}</Text>
              </View>
              <View style={styles.metaPill}>
                <Ionicons name="time-outline" size={12} color={COLORS.textMuted} />
                <Text style={styles.metaText}>{to12h(a.scheduled_time) || '—'}</Text>
              </View>
              <View style={[styles.metaPill, statusPillStyle(a.status)]}>
                <Text style={[styles.metaText, statusPillText(a.status)]}>{String(a.status).toUpperCase()}</Text>
              </View>
            </View>
            {a.cancellation_reason ? (
              <Text style={styles.cancelReason} numberOfLines={2}>“{a.cancellation_reason}”</Text>
            ) : null}
          </TouchableOpacity>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

function StatTile({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <View style={[styles.statTile, { borderColor: color + '33' }]}>
      <Text style={[styles.statValue, { color }]}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

function statusPillStyle(status: string) {
  const s = (status || '').toLowerCase();
  if (s === 'done') return { backgroundColor: COLORS.statusRunningBg, borderColor: COLORS.statusRunning + '44' };
  if (s === 'cancelled' || s === 'skipped') return { backgroundColor: COLORS.statusDelayedBg, borderColor: COLORS.statusDelayed + '44' };
  if (s === 'scheduled') return { backgroundColor: COLORS.statusPausedBg, borderColor: COLORS.statusPaused + '44' };
  return { backgroundColor: COLORS.surfaceMuted, borderColor: COLORS.border };
}

function statusPillText(status: string) {
  const s = (status || '').toLowerCase();
  if (s === 'done') return { color: COLORS.statusRunning };
  if (s === 'cancelled' || s === 'skipped') return { color: COLORS.statusDelayed };
  if (s === 'scheduled') return { color: COLORS.statusPaused };
  return { color: COLORS.textMuted };
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.background },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  err: { color: COLORS.statusDelayed, fontSize: 14 },
  head: {
    flexDirection: 'row', alignItems: 'center', gap: SPACING.sm,
    padding: SPACING.md, borderBottomWidth: 1, borderBottomColor: COLORS.border,
  },
  backBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: COLORS.surface, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: COLORS.border },
  title: { fontSize: 18, fontWeight: '700', color: COLORS.primary },
  sub: { fontSize: 12, color: COLORS.textMuted, marginTop: 2 },
  container: { padding: SPACING.lg, gap: SPACING.md, paddingBottom: SPACING.xl * 2 },
  card: {
    flexDirection: 'row', gap: SPACING.md, padding: SPACING.md,
    backgroundColor: COLORS.surface, borderRadius: RADIUS.card,
    borderWidth: 1, borderColor: COLORS.border, alignItems: 'center',
  },
  avatar: { width: 56, height: 56, borderRadius: 28, backgroundColor: COLORS.primary, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: '#fff', fontSize: 22, fontWeight: '800' },
  profName: { fontSize: 16, fontWeight: '700', color: COLORS.primary },
  profMeta: { fontSize: 12, color: COLORS.textMuted },
  statRow: { flexDirection: 'row', gap: SPACING.sm },
  statTile: {
    flex: 1, padding: SPACING.sm, borderRadius: RADIUS.input,
    backgroundColor: COLORS.surface, borderWidth: 1, alignItems: 'center', gap: 2,
  },
  statValue: { fontSize: 22, fontWeight: '800' },
  statLabel: { fontSize: 9, letterSpacing: 1.2, color: COLORS.textMuted, fontWeight: '700' },
  tabRow: { flexDirection: 'row', gap: SPACING.xs, marginTop: 4 },
  tab: {
    flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    gap: 6, paddingVertical: 10, paddingHorizontal: 8,
    borderRadius: RADIUS.pill,
    borderWidth: 1, borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
  },
  tabText: { fontSize: 12, fontWeight: '700', color: COLORS.primary },
  tabCount: { paddingHorizontal: 7, paddingVertical: 1, borderRadius: 10, backgroundColor: COLORS.surfaceMuted },
  tabCountText: { fontSize: 10, fontWeight: '800', color: COLORS.primary },
  empty: { padding: SPACING.xl, alignItems: 'center' },
  emptyText: { color: COLORS.textMuted, fontStyle: 'italic' },
  apptCard: {
    padding: SPACING.md, backgroundColor: COLORS.surface,
    borderRadius: RADIUS.card, borderWidth: 1, borderColor: COLORS.border, gap: SPACING.sm,
  },
  apptHead: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  apptSvc: { fontSize: 15, fontWeight: '700', color: COLORS.primary },
  apptSub: { fontSize: 11, color: COLORS.textMuted, marginTop: 2 },
  apptToken: { fontSize: 18, fontWeight: '800', color: COLORS.accent },
  apptMeta: { flexDirection: 'row', gap: 6, flexWrap: 'wrap' },
  metaPill: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    paddingHorizontal: 8, paddingVertical: 4,
    borderRadius: RADIUS.pill, backgroundColor: COLORS.surfaceMuted,
    borderWidth: 1, borderColor: COLORS.border,
  },
  metaText: { fontSize: 10, fontWeight: '700', color: COLORS.textMuted, letterSpacing: 0.3 },
  cancelReason: { fontSize: 11, color: COLORS.statusDelayed, fontStyle: 'italic' },
});
