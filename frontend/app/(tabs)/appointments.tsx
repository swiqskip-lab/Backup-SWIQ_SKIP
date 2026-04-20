import React, { useCallback, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
  RefreshControl,
  TouchableOpacity,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { apiRequest, useAuth } from '../../auth';
import { COLORS, SPACING, RADIUS } from '../../theme';
import { to12h, prettyDate } from '../../utils/time';

interface Appointment {
  appointment_id: string;
  service_id: string;
  user_name: string;
  status: string;
  queue_number: number;
  booked_at: string;
  scheduled_date?: string | null;
  scheduled_time?: string | null;
  cancellation_reason?: string;
  cancelled_by?: string;
  rescheduled_from?: string | null;
  user_phone?: string;
}

const FILTERS = [
  { key: 'all', label: 'All', icon: 'list-outline' },
  { key: 'done', label: 'Attended', icon: 'checkmark-circle-outline' },
  { key: 'scheduled', label: 'Scheduled', icon: 'calendar-outline' },
  { key: 'waiting', label: 'In queue', icon: 'pulse-outline' },
  { key: 'cancelled', label: 'Cancelled', icon: 'close-circle-outline' },
  { key: 'skipped', label: 'Skipped', icon: 'play-skip-forward-outline' },
];

export default function History() {
  const { token } = useAuth();
  const [items, setItems] = useState<Appointment[]>([]);
  const [services, setServices] = useState<Record<string, any>>({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [filter, setFilter] = useState('all');

  const load = useCallback(async () => {
    try {
      const [appts, allSvc] = await Promise.all([
        apiRequest('/appointments/mine', { method: 'GET' }, token),
        apiRequest('/services', { method: 'GET' }, token),
      ]);
      setItems(appts);
      const m: Record<string, any> = {};
      allSvc.forEach((s: any) => { m[s.service_id] = s; });
      setServices(m);
    } catch {}
    setLoading(false);
    setRefreshing(false);
  }, [token]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: items.length, done: 0, scheduled: 0, waiting: 0, cancelled: 0, skipped: 0, serving: 0 };
    for (const a of items) {
      c[a.status] = (c[a.status] || 0) + 1;
    }
    return c;
  }, [items]);

  const filtered = useMemo(() => {
    if (filter === 'all') return items;
    return items.filter((a) => a.status === filter);
  }, [items, filter]);

  const statusStyle = (s: string) => {
    if (s === 'done') return { bg: COLORS.statusRunningBg, fg: COLORS.statusRunning, icon: 'checkmark' as const };
    if (s === 'serving') return { bg: COLORS.statusRunningBg, fg: COLORS.statusRunning, icon: 'medical' as const };
    if (s === 'scheduled') return { bg: COLORS.statusPausedBg, fg: COLORS.statusPaused, icon: 'calendar' as const };
    if (s === 'waiting') return { bg: '#E6EEF3', fg: COLORS.accent, icon: 'pulse' as const };
    if (s === 'cancelled') return { bg: COLORS.statusDelayedBg, fg: COLORS.statusDelayed, icon: 'close' as const };
    if (s === 'skipped') return { bg: '#F1EBE0', fg: '#8A6B2E', icon: 'play-skip-forward' as const };
    return { bg: COLORS.surfaceMuted, fg: COLORS.textMuted, icon: 'ellipsis-horizontal' as const };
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

        {/* Summary grid */}
        <View style={styles.summaryRow}>
          <View style={[styles.summaryCard, { backgroundColor: COLORS.statusRunningBg }]}>
            <Text style={[styles.summaryNum, { color: COLORS.statusRunning }]}>{counts.done || 0}</Text>
            <Text style={styles.summaryLbl}>Attended</Text>
          </View>
          <View style={[styles.summaryCard, { backgroundColor: COLORS.statusPausedBg }]}>
            <Text style={[styles.summaryNum, { color: COLORS.statusPaused }]}>{counts.scheduled || 0}</Text>
            <Text style={styles.summaryLbl}>Scheduled</Text>
          </View>
          <View style={[styles.summaryCard, { backgroundColor: COLORS.statusDelayedBg }]}>
            <Text style={[styles.summaryNum, { color: COLORS.statusDelayed }]}>{counts.cancelled || 0}</Text>
            <Text style={styles.summaryLbl}>Cancelled</Text>
          </View>
          <View style={[styles.summaryCard, { backgroundColor: COLORS.surfaceMuted }]}>
            <Text style={[styles.summaryNum, { color: COLORS.primary }]}>{counts.all || 0}</Text>
            <Text style={styles.summaryLbl}>Total</Text>
          </View>
        </View>

        {/* Filter pills */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={styles.filterRow}>
          {FILTERS.map((f) => {
            const active = filter === f.key;
            const n = counts[f.key] ?? 0;
            return (
              <TouchableOpacity
                key={f.key}
                testID={`history-filter-${f.key}`}
                onPress={() => setFilter(f.key)}
                style={[styles.filterPill, active && styles.filterPillActive]}
              >
                <Ionicons name={f.icon as any} size={14} color={active ? '#fff' : COLORS.textMain} />
                <Text style={[styles.filterText, active && { color: '#fff' }]}>{f.label}</Text>
                <View style={[styles.countBadge, active && { backgroundColor: 'rgba(255,255,255,0.2)' }]}>
                  <Text style={[styles.countText, active && { color: '#fff' }]}>{n}</Text>
                </View>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {filtered.length === 0 ? (
          <View style={styles.emptyBox}>
            <Ionicons name="file-tray-outline" size={40} color={COLORS.textMuted} />
            <Text style={styles.emptyText}>No {filter === 'all' ? 'appointments' : filter} yet</Text>
          </View>
        ) : (
          filtered.map((a) => {
            const st = statusStyle(a.status);
            const svc = services[a.service_id] || {};
            const whenText = a.scheduled_date && a.scheduled_time
              ? `${prettyDate(a.scheduled_date)} · ${to12h(a.scheduled_time)}`
              : new Date(a.booked_at).toLocaleString();
            return (
              <View key={a.appointment_id} style={styles.card} testID={`appt-${a.appointment_id}`}>
                <View style={styles.cardHeader}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.svcName} numberOfLines={1}>{svc.name || 'Service'}</Text>
                    <Text style={styles.svcProvider} numberOfLines={1}>
                      {svc.provider_name || '—'} · {(svc.category || '').toUpperCase()}
                    </Text>
                  </View>
                  <View style={[styles.statusPill, { backgroundColor: st.bg }]}>
                    <Ionicons name={st.icon} size={12} color={st.fg} />
                    <Text style={[styles.statusText, { color: st.fg }]}>{a.status}</Text>
                  </View>
                </View>

                <View style={styles.metaRow}>
                  <View style={styles.metaItem}>
                    <Ionicons name="pricetag-outline" size={13} color={COLORS.textMuted} />
                    <Text style={styles.metaText}>Token #{a.queue_number}</Text>
                  </View>
                  <View style={styles.metaItem}>
                    <Ionicons name="time-outline" size={13} color={COLORS.textMuted} />
                    <Text style={styles.metaText}>{whenText}</Text>
                  </View>
                  {svc.location ? (
                    <View style={styles.metaItem}>
                      <Ionicons name="location-outline" size={13} color={COLORS.textMuted} />
                      <Text style={styles.metaText} numberOfLines={1}>{svc.location}</Text>
                    </View>
                  ) : null}
                </View>

                {a.cancellation_reason ? (
                  <View style={styles.reasonBox}>
                    <Text style={styles.reasonLabel}>CANCELLED {a.cancelled_by ? `BY ${a.cancelled_by.toUpperCase()}` : ''}</Text>
                    <Text style={styles.reasonText}>{a.cancellation_reason}</Text>
                  </View>
                ) : null}

                {a.rescheduled_from ? (
                  <Text style={styles.rescheduledNote}>↩︎ Rescheduled from {a.rescheduled_from}</Text>
                ) : null}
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
  container: { padding: SPACING.lg, gap: SPACING.sm, paddingBottom: SPACING.xl * 2 },
  title: { fontSize: 28, fontWeight: '400', color: COLORS.primary, letterSpacing: -0.5 },
  subtitle: { fontSize: 13, color: COLORS.textMuted, marginBottom: SPACING.sm },
  summaryRow: { flexDirection: 'row', gap: 6, marginTop: 4 },
  summaryCard: { flex: 1, padding: SPACING.sm, borderRadius: RADIUS.input, alignItems: 'center' },
  summaryNum: { fontSize: 22, fontWeight: '800' },
  summaryLbl: { fontSize: 10, color: COLORS.textMuted, letterSpacing: 1, marginTop: 2, fontWeight: '600' },
  filterRow: { gap: 6, paddingVertical: 4, paddingRight: SPACING.lg },
  filterPill: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    paddingHorizontal: 12, paddingVertical: 8,
    borderRadius: RADIUS.pill, borderWidth: 1, borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
  },
  filterPillActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  filterText: { fontSize: 12, color: COLORS.textMain, fontWeight: '500' },
  countBadge: { backgroundColor: COLORS.surfaceMuted, paddingHorizontal: 6, paddingVertical: 1, borderRadius: 8, minWidth: 18, alignItems: 'center' },
  countText: { fontSize: 10, fontWeight: '700', color: COLORS.textMuted },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.card, borderWidth: 1, borderColor: COLORS.border,
    padding: SPACING.md, gap: SPACING.sm, marginTop: 6,
  },
  cardHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: SPACING.sm },
  svcName: { fontSize: 16, fontWeight: '600', color: COLORS.textMain },
  svcProvider: { fontSize: 11, color: COLORS.textMuted, marginTop: 2, letterSpacing: 0.5 },
  statusPill: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 4, borderRadius: RADIUS.pill },
  statusText: { fontSize: 11, fontWeight: '700', textTransform: 'capitalize' },
  metaRow: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.md, marginTop: 2 },
  metaItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  metaText: { fontSize: 12, color: COLORS.textMuted },
  reasonBox: { backgroundColor: COLORS.statusDelayedBg, padding: SPACING.sm, borderRadius: RADIUS.input, marginTop: 4 },
  reasonLabel: { fontSize: 10, letterSpacing: 1, color: COLORS.statusDelayed, fontWeight: '700' },
  reasonText: { fontSize: 13, color: COLORS.statusDelayed, marginTop: 2, fontStyle: 'italic' },
  rescheduledNote: { fontSize: 11, color: COLORS.statusPaused, fontStyle: 'italic' },
  emptyBox: { padding: SPACING.xl, alignItems: 'center', gap: SPACING.sm },
  emptyText: { color: COLORS.textMuted, fontSize: 14 },
});
