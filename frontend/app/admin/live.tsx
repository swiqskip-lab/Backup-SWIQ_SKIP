import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, ActivityIndicator, TouchableOpacity, RefreshControl } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter, useFocusEffect } from 'expo-router';
import { apiRequest, useAuth } from '../../auth';
import { COLORS, SPACING, RADIUS, getServiceStatusInfo } from '../../theme';

interface LiveRow {
  service_id: string;
  name: string;
  category: string;
  status: string;
  provider_name: string;
  location: string;
  client_code: string;
  avg_minutes_per_person: number;
  live_queue: number;
  now_serving: number | null;
  now_serving_name: string | null;
  owner: { name?: string; email?: string; phone?: string };
  today: { booked: number; done: number; cancelled: number };
}

export default function AdminLiveDashboard() {
  const { token } = useAuth();
  const router = useRouter();
  const [rows, setRows] = useState<LiveRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [asOf, setAsOf] = useState<string>('');
  const [filter, setFilter] = useState<'all' | 'running' | 'paused' | 'closed'>('all');

  const load = useCallback(async () => {
    try {
      const res = await apiRequest('/admin/clients/live', { method: 'GET' }, token);
      setRows(res.rows || []);
      setAsOf(res.as_of || '');
    } catch (e: any) {
      console.log('live dashboard err', e.message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [token]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  // Auto-refresh every 20s while visible
  useEffect(() => {
    const h = setInterval(load, 20000);
    return () => clearInterval(h);
  }, [load]);

  const visible = filter === 'all' ? rows : rows.filter((r) => {
    const s = (r.status || '').toLowerCase();
    if (filter === 'closed') return s === 'closed' || s === 'offline';
    return s === filter;
  });

  const counts = {
    all: rows.length,
    running: rows.filter((r) => r.status === 'running').length,
    paused: rows.filter((r) => r.status === 'paused').length,
    closed: rows.filter((r) => r.status === 'closed' || r.status === 'offline').length,
  };

  if (loading) {
    return <SafeAreaView style={styles.safe}><View style={styles.center}><ActivityIndicator color={COLORS.primary} /></View></SafeAreaView>;
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.head}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn} testID="admin-live-back">
          <Ionicons name="arrow-back" size={20} color={COLORS.primary} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Live clients</Text>
          <Text style={styles.sub}>Real-time status · auto-refreshes every 20s</Text>
        </View>
        <TouchableOpacity onPress={load} style={styles.refreshBtn} testID="admin-live-refresh">
          <Ionicons name="refresh" size={18} color={COLORS.accent} />
        </TouchableOpacity>
      </View>

      <View style={styles.filterRow}>
        <FilterChip active={filter === 'all'} label="All" count={counts.all} onPress={() => setFilter('all')} />
        <FilterChip active={filter === 'running'} label="Open" count={counts.running} color={COLORS.statusRunning} onPress={() => setFilter('running')} />
        <FilterChip active={filter === 'paused'} label="Paused" count={counts.paused} color={COLORS.statusPaused} onPress={() => setFilter('paused')} />
        <FilterChip active={filter === 'closed'} label="Offline" count={counts.closed} color={COLORS.statusDelayed} onPress={() => setFilter('closed')} />
      </View>

      <ScrollView
        contentContainerStyle={styles.container}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} />}
      >
        {visible.length === 0 ? (
          <View style={styles.empty}><Text style={styles.emptyText}>No clients match this filter.</Text></View>
        ) : visible.map((r) => {
          const st = getServiceStatusInfo(r.status);
          return (
            <TouchableOpacity
              key={r.service_id}
              style={[styles.card, { borderLeftWidth: 4, borderLeftColor: st.fg }]}
              onPress={() => router.push(`/admin/client/${r.service_id}`)}
              testID={`live-client-${r.service_id}`}
            >
              <View style={styles.cardHead}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.cardName} numberOfLines={1}>{r.name}</Text>
                  <Text style={styles.cardSub} numberOfLines={1}>
                    {(r.category || '').toUpperCase()} · {r.provider_name || r.owner.name || ''}
                  </Text>
                </View>
                <View style={[styles.statusPill, { backgroundColor: st.bg, borderColor: st.fg + '44' }]}>
                  <View style={[styles.statusDot, { backgroundColor: st.dot }]} />
                  <Text style={[styles.statusText, { color: st.fg }]}>{st.label}</Text>
                </View>
              </View>

              <View style={styles.liveStatusHeader}>
                <View style={[styles.liveDot, { backgroundColor: st.dot }]} />
                <Text style={styles.liveStatusTitle}>LIVE STATUS</Text>
              </View>
              <View style={styles.metricRow}>
                <Metric label="IN QUEUE" value={`${r.live_queue}`} highlight />
                <Metric label="SERVING" value={r.now_serving ? `#${r.now_serving}` : '—'} />
                <Metric label="AVG" value={`${r.avg_minutes_per_person}m`} />
              </View>

              <View style={styles.todayRow}>
                <Text style={styles.todayLbl}>TODAY</Text>
                <Text style={styles.todayBit}>{r.today.booked} booked</Text>
                <Text style={[styles.todayBit, { color: COLORS.statusRunning }]}>{r.today.done} done</Text>
                <Text style={[styles.todayBit, { color: COLORS.statusDelayed }]}>{r.today.cancelled} cancel</Text>
                <Ionicons name="chevron-forward" size={14} color={COLORS.textMuted} style={{ marginLeft: 'auto' }} />
              </View>
            </TouchableOpacity>
          );
        })}

        {asOf ? <Text style={styles.asOf}>Last refreshed: {new Date(asOf).toLocaleTimeString()}</Text> : null}
      </ScrollView>
    </SafeAreaView>
  );
}

function Metric({ label, value, highlight }: { label: string; value: string; highlight?: boolean }) {
  return (
    <View style={[styles.metric, highlight && { backgroundColor: COLORS.primary }]}>
      <Text style={[styles.metricLabel, highlight && { color: '#C9D7DE' }]}>{label}</Text>
      <Text style={[styles.metricValue, highlight && { color: '#fff' }]}>{value}</Text>
    </View>
  );
}

function FilterChip({ active, label, count, onPress, color }: { active: boolean; label: string; count: number; onPress: () => void; color?: string }) {
  return (
    <TouchableOpacity
      onPress={onPress}
      style={[styles.filterChip, active && { backgroundColor: color || COLORS.primary, borderColor: color || COLORS.primary }]}
    >
      <Text style={[styles.filterText, active && { color: '#fff' }]}>{label}</Text>
      <View style={[styles.filterCount, active && { backgroundColor: 'rgba(255,255,255,0.2)' }]}>
        <Text style={[styles.filterCountText, active && { color: '#fff' }]}>{count}</Text>
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.background },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  head: {
    flexDirection: 'row', alignItems: 'center', gap: SPACING.sm,
    padding: SPACING.md, borderBottomWidth: 1, borderBottomColor: COLORS.border,
  },
  backBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: COLORS.surface, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: COLORS.border },
  refreshBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: COLORS.surface, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: COLORS.border },
  title: { fontSize: 18, fontWeight: '700', color: COLORS.primary },
  sub: { fontSize: 11, color: COLORS.textMuted, marginTop: 2 },
  filterRow: { flexDirection: 'row', gap: 6, paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm },
  filterChip: {
    flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4,
    paddingVertical: 8, borderRadius: RADIUS.pill,
    backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border,
  },
  filterText: { fontSize: 11, fontWeight: '700', color: COLORS.primary },
  filterCount: { paddingHorizontal: 6, paddingVertical: 1, borderRadius: 10, backgroundColor: COLORS.surfaceMuted },
  filterCountText: { fontSize: 9, fontWeight: '800', color: COLORS.primary },
  container: { padding: SPACING.md, gap: SPACING.md, paddingBottom: SPACING.xl * 2 },
  card: {
    padding: SPACING.md, backgroundColor: COLORS.surface,
    borderRadius: RADIUS.card, borderWidth: 1, borderColor: COLORS.border, gap: SPACING.sm,
  },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  cardName: { fontSize: 16, fontWeight: '700', color: COLORS.primary },
  cardSub: { fontSize: 11, color: COLORS.textMuted, marginTop: 2, letterSpacing: 0.3 },
  statusPill: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, paddingVertical: 4, borderRadius: RADIUS.pill, borderWidth: 1 },
  statusDot: { width: 7, height: 7, borderRadius: 4 },
  statusText: { fontSize: 11, fontWeight: '800', letterSpacing: 0.3 },
  liveStatusHeader: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    marginTop: 2, marginBottom: 2,
  },
  liveDot: { width: 7, height: 7, borderRadius: 4 },
  liveStatusTitle: {
    fontSize: 10, fontWeight: '800', letterSpacing: 1.8, color: COLORS.primary,
  },
  metricRow: { flexDirection: 'row', gap: 6 },
  metric: {
    flex: 1, alignItems: 'center', gap: 2,
    paddingVertical: 10, paddingHorizontal: 4,
    backgroundColor: COLORS.surfaceMuted, borderRadius: RADIUS.input,
  },
  metricLabel: { fontSize: 9, letterSpacing: 1.2, fontWeight: '700', color: COLORS.textMuted },
  metricValue: { fontSize: 17, fontWeight: '800', color: COLORS.primary, letterSpacing: -0.3 },
  todayRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: SPACING.sm, borderTopWidth: 1, borderTopColor: COLORS.border },
  todayLbl: { fontSize: 9, letterSpacing: 1.2, fontWeight: '800', color: COLORS.textMuted },
  todayBit: { fontSize: 11, fontWeight: '700', color: COLORS.primary },
  empty: { padding: SPACING.xl, alignItems: 'center' },
  emptyText: { color: COLORS.textMuted, fontStyle: 'italic' },
  asOf: { fontSize: 10, color: COLORS.textMuted, textAlign: 'center', marginTop: 8 },
});
