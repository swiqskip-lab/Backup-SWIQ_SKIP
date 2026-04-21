import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, ActivityIndicator, TouchableOpacity, RefreshControl, TextInput } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { apiRequest, useAuth } from '../../../auth';
import { COLORS, SPACING, RADIUS } from '../../../theme';
import { to12h, prettyDate } from '../../../utils/time';

type Metric = 'customers' | 'clients' | 'services' | 'today' | 'appointments' | 'top_clients';

export default function StatDetail() {
  const { metric } = useLocalSearchParams<{ metric: string }>();
  const m = (metric as Metric) || 'customers';
  const { token } = useAuth();
  const router = useRouter();
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [q, setQ] = useState('');
  const [dateFilter, setDateFilter] = useState(new Date().toISOString().slice(0, 10));

  const title = ({
    customers: 'All customers',
    clients: 'All clients',
    services: 'All services',
    today: `Today · ${prettyDate(dateFilter)}`,
    appointments: 'All appointments',
    top_clients: 'Top clients',
  } as Record<Metric, string>)[m] || 'Details';

  const load = async () => {
    try {
      if (m === 'customers') {
        const qs = new URLSearchParams({ role: 'customer' });
        if (q) qs.set('q', q);
        const d = await apiRequest(`/admin/users?${qs}`, { method: 'GET' }, token);
        setItems(d || []);
      } else if (m === 'clients' || m === 'top_clients') {
        const qs = new URLSearchParams({ role: 'staff' });
        if (q) qs.set('q', q);
        const d = await apiRequest(`/admin/users?${qs}`, { method: 'GET' }, token);
        setItems(d || []);
      } else if (m === 'services') {
        const d = await apiRequest('/services', { method: 'GET' }, token);
        setItems(d || []);
      } else if (m === 'today' || m === 'appointments') {
        const qs = new URLSearchParams();
        if (m === 'today') qs.set('date', dateFilter);
        else if (dateFilter) qs.set('date', dateFilter);
        const d = await apiRequest(`/admin/appointments?${qs}`, { method: 'GET' }, token);
        setItems(d || []);
      }
    } catch (e: any) {
      console.log('stat detail err', e.message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useFocusEffect(useCallback(() => { load(); }, [m, dateFilter]));

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.topBar}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}><Ionicons name="chevron-back" size={22} color={COLORS.primary} /></TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>{title}</Text>
          <Text style={styles.sub}>{items.length} record(s)</Text>
        </View>
      </View>

      {(m === 'customers' || m === 'clients' || m === 'top_clients') && (
        <View style={styles.searchRow}>
          <Ionicons name="search-outline" size={16} color={COLORS.textMuted} />
          <TextInput value={q} onChangeText={setQ} placeholder="Search name / email / phone" placeholderTextColor={COLORS.textMuted} style={styles.searchInput} autoCapitalize="none" onSubmitEditing={load} returnKeyType="search" />
        </View>
      )}
      {(m === 'today' || m === 'appointments') && (
        <View style={styles.searchRow}>
          <Ionicons name="calendar-outline" size={16} color={COLORS.textMuted} />
          <TextInput value={dateFilter} onChangeText={setDateFilter} placeholder="YYYY-MM-DD" placeholderTextColor={COLORS.textMuted} style={styles.searchInput} autoCapitalize="none" />
          <TouchableOpacity onPress={load} style={styles.goBtn}><Ionicons name="refresh" size={14} color="#fff" /></TouchableOpacity>
        </View>
      )}

      {loading ? <View style={styles.center}><ActivityIndicator color={COLORS.primary} /></View> : (
        <ScrollView contentContainerStyle={{ padding: SPACING.md, gap: SPACING.sm, paddingBottom: SPACING.xl * 2 }} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} />}>
          {items.length === 0 ? <Text style={styles.empty}>No records found.</Text> : null}
          {items.map((it, i) => {
            if (m === 'customers' || m === 'clients' || m === 'top_clients') {
              const isClient = m !== 'customers';
              return (
                <TouchableOpacity key={it.user_id || i} style={styles.card} onPress={() => isClient && it.service_id ? router.push(`/admin/client/${it.service_id}`) : null}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.name}>{it.name}</Text>
                    <Text style={styles.meta}>{it.email}</Text>
                    {it.phone ? <Text style={styles.meta}>📞 {it.phone}</Text> : null}
                    {isClient && (it as any).service_name ? (
                      <Text style={[styles.meta, { color: COLORS.accent }]}>🏢 {(it as any).service_name} · {(it as any).service_category}</Text>
                    ) : null}
                  </View>
                  <View style={{ alignItems: 'flex-end', gap: 4 }}>
                    <Text style={styles.countBig}>{it.appointment_count ?? 0}</Text>
                    <Text style={styles.countLabel}>appts</Text>
                  </View>
                </TouchableOpacity>
              );
            }
            if (m === 'services') {
              return (
                <TouchableOpacity key={it.service_id} style={styles.card} onPress={() => router.push(`/admin/client/${it.service_id}`)}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.name}>{it.name}</Text>
                    <Text style={styles.meta}>{it.category} · {it.client_code}</Text>
                  </View>
                  <Ionicons name="chevron-forward" size={18} color={COLORS.textMuted} />
                </TouchableOpacity>
              );
            }
            if (m === 'today' || m === 'appointments') {
              return (
                <View key={it.appointment_id || i} style={styles.card}>
                  <View style={[styles.statusDot, { backgroundColor: it.status === 'done' ? '#1F6B3A' : it.status === 'cancelled' ? COLORS.statusDelayed : COLORS.accent }]} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.name}>{it.user_name || 'Walk-in'} → {it.service_name}</Text>
                    <Text style={styles.meta}>{it.scheduled_date ? prettyDate(it.scheduled_date) : 'Live queue'} · {it.scheduled_time ? to12h(it.scheduled_time) : ''} · #{it.queue_number}</Text>
                  </View>
                  <Text style={[styles.statusText, { color: it.status === 'done' ? '#1F6B3A' : it.status === 'cancelled' ? COLORS.statusDelayed : COLORS.accent }]}>{it.status}</Text>
                </View>
              );
            }
            return null;
          })}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.background },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  topBar: { flexDirection: 'row', padding: SPACING.md, alignItems: 'center', gap: SPACING.sm, backgroundColor: COLORS.surface, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  backBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: COLORS.surfaceMuted, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 18, fontWeight: '700', color: COLORS.primary },
  sub: { fontSize: 11, color: COLORS.textMuted, marginTop: 2 },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 8, margin: SPACING.md, paddingHorizontal: 12, borderRadius: 10, backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border },
  searchInput: { flex: 1, paddingVertical: 10, fontSize: 14, color: COLORS.primary },
  goBtn: { width: 30, height: 30, borderRadius: 15, backgroundColor: COLORS.primary, alignItems: 'center', justifyContent: 'center' },
  card: { flexDirection: 'row', alignItems: 'center', padding: SPACING.md, borderRadius: RADIUS.card, backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border, gap: SPACING.sm },
  name: { fontSize: 14, fontWeight: '700', color: COLORS.primary },
  meta: { fontSize: 11, color: COLORS.textMuted, marginTop: 2 },
  countBig: { fontSize: 20, fontWeight: '800', color: COLORS.accent },
  countLabel: { fontSize: 9, letterSpacing: 1, color: COLORS.textMuted, fontWeight: '700' },
  statusDot: { width: 10, height: 10, borderRadius: 5 },
  statusText: { fontSize: 10, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 1 },
  empty: { textAlign: 'center', color: COLORS.textMuted, fontStyle: 'italic', padding: 40 },
});
