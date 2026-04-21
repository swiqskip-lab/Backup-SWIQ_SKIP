import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, ActivityIndicator, RefreshControl, TouchableOpacity, TextInput, FlatList } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { apiRequest, useAuth } from '../../../auth';
import { COLORS, SPACING, RADIUS } from '../../../theme';
import { to12h, prettyDate } from '../../../utils/time';

interface Overview {
  service: any;
  owner: any;
  totals: { appointments: number; done: number; cancelled: number; unique_customers: number; live_queue: number };
  today: { booked: number; done: number; cancelled: number };
}

interface TimelinePoint { date: string; booked: number; done: number; cancelled: number }

export default function AdminClientDrilldown() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { token } = useAuth();
  const router = useRouter();
  const [ov, setOv] = useState<Overview | null>(null);
  const [timeline, setTimeline] = useState<TimelinePoint[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [appts, setAppts] = useState<any[]>([]);
  const [apptsLoading, setApptsLoading] = useState(false);
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const [rangeDays, setRangeDays] = useState(30);

  const load = async () => {
    try {
      const [o, t] = await Promise.all([
        apiRequest(`/admin/clients/${id}/overview`, { method: 'GET' }, token),
        apiRequest(`/admin/clients/${id}/timeline?days=${rangeDays}`, { method: 'GET' }, token),
      ]);
      setOv(o);
      setTimeline(t);
    } catch (e: any) {
      console.log('drill load err', e.message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  const loadAppts = async () => {
    setApptsLoading(true);
    try {
      const qs = new URLSearchParams({ service_id: id as string });
      if (dateFrom) qs.set('date_from', dateFrom);
      if (dateTo) qs.set('date_to', dateTo);
      const d = await apiRequest(`/admin/appointments?${qs.toString()}`, { method: 'GET' }, token);
      setAppts(d || []);
    } catch (e: any) {
      console.log('loadAppts err', e.message);
    } finally {
      setApptsLoading(false);
    }
  };

  useFocusEffect(useCallback(() => { load(); loadAppts(); }, [id, rangeDays]));

  const maxVal = Math.max(1, ...timeline.map((p) => p.booked));
  const growth = timeline.length >= 14
    ? (() => {
        const h1 = timeline.slice(0, Math.floor(timeline.length / 2)).reduce((s, p) => s + p.booked, 0);
        const h2 = timeline.slice(Math.floor(timeline.length / 2)).reduce((s, p) => s + p.booked, 0);
        if (h1 === 0) return h2 > 0 ? 100 : 0;
        return Math.round(((h2 - h1) / h1) * 100);
      })()
    : 0;

  if (loading) {
    return <SafeAreaView style={styles.safe}><View style={styles.center}><ActivityIndicator size="large" color={COLORS.primary} /></View></SafeAreaView>;
  }
  if (!ov) {
    return <SafeAreaView style={styles.safe}><View style={styles.center}><Text>Not found</Text></View></SafeAreaView>;
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.topBar}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}><Ionicons name="chevron-back" size={22} color={COLORS.primary} /></TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>{ov.service.name}</Text>
          <Text style={styles.sub}>{ov.service.category} · {ov.service.client_code}</Text>
        </View>
        <TouchableOpacity onPress={() => router.push({ pathname: '/edit-profile', params: { admin_service_id: id } })} style={styles.editBtn} testID="admin-edit-client">
          <Ionicons name="create-outline" size={18} color="#fff" />
        </TouchableOpacity>
      </View>

      <ScrollView
        contentContainerStyle={{ padding: SPACING.lg, gap: SPACING.md, paddingBottom: SPACING.xl * 2 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); loadAppts(); }} />}
      >
        {/* Owner + service info */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Owner</Text>
          <Text style={styles.ownerName}>{ov.owner?.name || 'Unassigned'}</Text>
          <Text style={styles.ownerMeta}>{ov.owner?.email}</Text>
          {ov.owner?.phone ? <Text style={styles.ownerMeta}>📞 {ov.owner.phone}</Text> : null}
        </View>

        {/* All-time totals */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>All-time</Text>
          <View style={styles.statRow}>
            <Stat value={ov.totals.appointments} label="TOTAL" color="#1A3A8C" />
            <Stat value={ov.totals.done} label="COMPLETED" color="#1F6B3A" />
            <Stat value={ov.totals.cancelled} label="CANCELLED" color={COLORS.statusDelayed} />
            <Stat value={ov.totals.unique_customers} label="CUSTOMERS" color={COLORS.accent} />
          </View>
          <View style={[styles.inline, { marginTop: 8 }]}>
            <Ionicons name="people-outline" size={14} color={COLORS.accent} />
            <Text style={styles.inlineText}>{ov.totals.live_queue} in live queue now</Text>
          </View>
        </View>

        {/* Today */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Today</Text>
          <View style={styles.statRow}>
            <Stat value={ov.today.booked} label="BOOKED" color="#1A3A8C" />
            <Stat value={ov.today.done} label="DONE" color="#1F6B3A" />
            <Stat value={ov.today.cancelled} label="CANCELLED" color={COLORS.statusDelayed} />
          </View>
        </View>

        {/* Growth chart */}
        <View style={styles.card}>
          <View style={styles.rowBetween}>
            <Text style={styles.cardTitle}>Growth</Text>
            <View style={styles.rangePills}>
              {[7, 30, 90].map((d) => (
                <TouchableOpacity key={d} style={[styles.rangePill, rangeDays === d && styles.rangePillActive]} onPress={() => setRangeDays(d)}>
                  <Text style={[styles.rangePillText, rangeDays === d && { color: '#fff' }]}>{d}d</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
          <Text style={styles.cardSub}>{growth >= 0 ? '↑' : '↓'} {Math.abs(growth)}% vs previous period</Text>
          <View style={styles.chartWrap}>
            {timeline.map((p) => {
              const h = p.booked > 0 ? Math.max(2, (p.booked / maxVal) * 100) : 2;
              const showLabel = timeline.length <= 30 || (new Date(p.date).getDay() === 1);
              return (
                <View key={p.date} style={styles.bar}>
                  <View style={[styles.barBg, { height: 100 }]}>
                    <View style={[styles.barFill, { height: h }]} />
                  </View>
                  {showLabel ? <Text style={styles.barLabel}>{new Date(p.date).getDate()}</Text> : <View style={{ height: 10 }} />}
                </View>
              );
            })}
          </View>
        </View>

        {/* Appointments with date filter */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Appointments</Text>
          <View style={styles.filterRow}>
            <View style={styles.filterField}>
              <Text style={styles.filterLabel}>FROM</Text>
              <TextInput style={styles.filterInput} value={dateFrom} onChangeText={setDateFrom} placeholder="YYYY-MM-DD" placeholderTextColor={COLORS.textMuted} autoCapitalize="none" />
            </View>
            <View style={styles.filterField}>
              <Text style={styles.filterLabel}>TO</Text>
              <TextInput style={styles.filterInput} value={dateTo} onChangeText={setDateTo} placeholder="YYYY-MM-DD" placeholderTextColor={COLORS.textMuted} autoCapitalize="none" />
            </View>
            <TouchableOpacity style={styles.filterGo} onPress={loadAppts}>
              <Ionicons name="search" size={16} color="#fff" />
            </TouchableOpacity>
          </View>
          {apptsLoading ? <ActivityIndicator color={COLORS.primary} /> : (
            <>
              {appts.length === 0 ? <Text style={styles.empty}>No appointments in this range.</Text> : null}
              {appts.slice(0, 50).map((a) => (
                <View key={a.appointment_id} style={styles.apptRow}>
                  <View style={[styles.statusDot, { backgroundColor: a.status === 'done' ? '#1F6B3A' : a.status === 'cancelled' ? COLORS.statusDelayed : COLORS.accent }]} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.apptCustomer}>{a.user_name || 'Walk-in'}</Text>
                    <Text style={styles.apptMeta}>{a.scheduled_date ? prettyDate(a.scheduled_date) : 'live'} · {a.scheduled_time ? to12h(a.scheduled_time) : 'queue'} · #{a.queue_number}</Text>
                  </View>
                  <Text style={[styles.apptStatus, { color: a.status === 'done' ? '#1F6B3A' : a.status === 'cancelled' ? COLORS.statusDelayed : COLORS.accent }]}>{a.status}</Text>
                </View>
              ))}
              {appts.length > 50 ? <Text style={styles.moreText}>... and {appts.length - 50} more</Text> : null}
            </>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function Stat({ value, label, color }: { value: number; label: string; color: string }) {
  return (
    <View style={[styles.stat]}>
      <Text style={[styles.statNum, { color }]}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.background },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  topBar: { flexDirection: 'row', padding: SPACING.md, alignItems: 'center', gap: SPACING.sm, backgroundColor: COLORS.surface, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  backBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: COLORS.surfaceMuted, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 18, fontWeight: '700', color: COLORS.primary },
  sub: { fontSize: 11, color: COLORS.textMuted, marginTop: 2, textTransform: 'uppercase', letterSpacing: 1 },
  editBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: COLORS.primary, alignItems: 'center', justifyContent: 'center' },
  card: { backgroundColor: COLORS.surface, padding: SPACING.md, borderRadius: RADIUS.card, borderWidth: 1, borderColor: COLORS.border, gap: SPACING.sm },
  cardTitle: { fontSize: 15, fontWeight: '700', color: COLORS.primary },
  cardSub: { fontSize: 11, color: COLORS.textMuted, marginTop: -4 },
  ownerName: { fontSize: 16, fontWeight: '700', color: COLORS.primary },
  ownerMeta: { fontSize: 12, color: COLORS.textMuted },
  statRow: { flexDirection: 'row', gap: SPACING.sm },
  stat: { flex: 1, alignItems: 'center', padding: SPACING.sm, backgroundColor: COLORS.surfaceMuted, borderRadius: RADIUS.input },
  statNum: { fontSize: 20, fontWeight: '800' },
  statLabel: { fontSize: 9, letterSpacing: 1, color: COLORS.textMuted, fontWeight: '700', marginTop: 4 },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  inlineText: { fontSize: 12, color: COLORS.textMuted },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  rangePills: { flexDirection: 'row', gap: 4 },
  rangePill: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.surfaceMuted },
  rangePillActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  rangePillText: { fontSize: 10, fontWeight: '700', color: COLORS.primary },
  chartWrap: { flexDirection: 'row', alignItems: 'flex-end', gap: 2, paddingVertical: 8 },
  bar: { flex: 1, alignItems: 'center', gap: 2 },
  barBg: { width: '100%', backgroundColor: COLORS.surfaceMuted, borderRadius: 3, justifyContent: 'flex-end', overflow: 'hidden' },
  barFill: { width: '100%', backgroundColor: COLORS.accent, borderRadius: 3 },
  barLabel: { fontSize: 8, color: COLORS.textMuted },
  filterRow: { flexDirection: 'row', gap: SPACING.sm, alignItems: 'flex-end' },
  filterField: { flex: 1 },
  filterLabel: { fontSize: 10, letterSpacing: 1, color: COLORS.textMuted, fontWeight: '700', marginBottom: 4 },
  filterInput: { padding: 10, borderRadius: RADIUS.input, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.surfaceMuted, fontSize: 13, color: COLORS.primary },
  filterGo: { width: 40, height: 40, borderRadius: 20, backgroundColor: COLORS.primary, alignItems: 'center', justifyContent: 'center' },
  apptRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, paddingVertical: 8, borderTopWidth: 1, borderTopColor: COLORS.border },
  statusDot: { width: 8, height: 8, borderRadius: 4 },
  apptCustomer: { fontSize: 13, fontWeight: '600', color: COLORS.primary },
  apptMeta: { fontSize: 11, color: COLORS.textMuted, marginTop: 2 },
  apptStatus: { fontSize: 10, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 1 },
  empty: { fontSize: 12, color: COLORS.textMuted, textAlign: 'center', fontStyle: 'italic', paddingVertical: 12 },
  moreText: { fontSize: 11, color: COLORS.textMuted, textAlign: 'center', paddingTop: 8 },
});
