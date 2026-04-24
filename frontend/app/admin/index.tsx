import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, ActivityIndicator, RefreshControl, TouchableOpacity } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { apiRequest, useAuth } from '../../auth';
import { COLORS, SPACING, RADIUS } from '../../theme';
import SwiqLogo from '../../components/SwiqLogo';
import NotificationBell from '../../components/NotificationBell';

interface Stats {
  users: { customers: number; clients: number; admins: number };
  services: number;
  appointments: { total: number; today: number; today_done: number; today_cancelled: number };
  top_clients: Array<{ service_id: string; name: string; category: string; count: number }>;
}

export default function AdminDashboard() {
  const { token, user, logout } = useAuth();
  const router = useRouter();
  const [stats, setStats] = useState<Stats | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = async () => {
    try {
      const s = await apiRequest('/admin/stats', { method: 'GET' }, token);
      setStats(s);
    } catch (e: any) {
      console.log('stats error', e.message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useFocusEffect(useCallback(() => { load(); }, []));

  const onRefresh = () => { setRefreshing(true); load(); };

  if (loading) {
    return <SafeAreaView style={styles.safe}><View style={styles.center}><ActivityIndicator size="large" color={COLORS.primary} /></View></SafeAreaView>;
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={styles.container} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={COLORS.primary} />}>
        <View style={styles.headRow}>
          <View style={styles.brandFrame}><SwiqLogo size={48} shadow /></View>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>Admin Control</Text>
            <Text style={styles.sub}>Hi, {user?.name || 'Admin'}</Text>
          </View>
          <TouchableOpacity onPress={logout} style={styles.logoutBtn} testID="admin-logout">
            <Ionicons name="log-out-outline" size={20} color={COLORS.statusDelayed} />
          </TouchableOpacity>
          <NotificationBell />
        </View>

        <View style={styles.kpiRow}>
          <TouchableOpacity style={styles.kpi} onPress={() => router.push('/admin/stats/customers')} testID="kpi-customers">
            <Text style={styles.kpiNum}>{stats?.users.customers ?? 0}</Text>
            <Text style={styles.kpiLabel}>CUSTOMERS</Text>
            <Ionicons name="chevron-forward" size={12} color={COLORS.textMuted} style={styles.kpiArrow} />
          </TouchableOpacity>
          <TouchableOpacity style={[styles.kpi, { backgroundColor: '#E0F7E9' }]} onPress={() => router.push('/admin/stats/clients')} testID="kpi-clients">
            <Text style={[styles.kpiNum, { color: '#1F6B3A' }]}>{stats?.users.clients ?? 0}</Text>
            <Text style={styles.kpiLabel}>CLIENTS</Text>
            <Ionicons name="chevron-forward" size={12} color={COLORS.textMuted} style={styles.kpiArrow} />
          </TouchableOpacity>
          <TouchableOpacity style={[styles.kpi, { backgroundColor: '#FFF3D6' }]} onPress={() => router.push('/admin/stats/services')} testID="kpi-services">
            <Text style={[styles.kpiNum, { color: '#8B6B00' }]}>{stats?.services ?? 0}</Text>
            <Text style={styles.kpiLabel}>SERVICES</Text>
            <Ionicons name="chevron-forward" size={12} color={COLORS.textMuted} style={styles.kpiArrow} />
          </TouchableOpacity>
        </View>

        <TouchableOpacity style={styles.card} onPress={() => router.push('/admin/stats/today')} testID="today-card">
          <View style={styles.rowBetween}>
            <Text style={styles.cardTitle}>Today</Text>
            <Ionicons name="chevron-forward" size={14} color={COLORS.textMuted} />
          </View>
          <View style={styles.miniRow}>
            <View style={styles.mini}><Text style={styles.miniNum}>{stats?.appointments.today ?? 0}</Text><Text style={styles.miniLabel}>Booked</Text></View>
            <View style={styles.mini}><Text style={[styles.miniNum, { color: '#1F6B3A' }]}>{stats?.appointments.today_done ?? 0}</Text><Text style={styles.miniLabel}>Completed</Text></View>
            <View style={styles.mini}><Text style={[styles.miniNum, { color: COLORS.statusDelayed }]}>{stats?.appointments.today_cancelled ?? 0}</Text><Text style={styles.miniLabel}>Cancelled</Text></View>
          </View>
        </TouchableOpacity>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Top Clients</Text>
          <Text style={styles.cardSub}>By total appointments</Text>
          {stats?.top_clients.length ? stats.top_clients.map((c, i) => (
            <TouchableOpacity key={c.service_id} style={styles.row} onPress={() => router.push(`/admin/client/${c.service_id}`)} testID={`top-client-${i}`}>
              <View style={styles.rank}><Text style={styles.rankText}>#{i + 1}</Text></View>
              <View style={{ flex: 1 }}>
                <Text style={styles.rowTitle}>{c.name}</Text>
                <Text style={styles.rowSub}>{c.category}</Text>
              </View>
              <Text style={styles.count}>{c.count}</Text>
              <Ionicons name="chevron-forward" size={16} color={COLORS.textMuted} />
            </TouchableOpacity>
          )) : <Text style={styles.empty}>No appointments yet.</Text>}
        </View>

        {/* Dashboard quick-actions (icon grid) */}
        <Text style={styles.sectionLabel}>QUICK ACTIONS</Text>
        <View style={styles.quickRow}>
          <TouchableOpacity style={styles.quick} onPress={() => router.push('/admin/growth')} testID="quick-growth">
            <View style={[styles.quickIconBox, { backgroundColor: COLORS.statusRunning + '1A' }]}>
              <Ionicons name="bar-chart" size={22} color={COLORS.statusRunning} />
            </View>
            <Text style={styles.quickText}>Growth</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.quick} onPress={() => router.push('/admin/clients')} testID="quick-clients">
            <View style={[styles.quickIconBox, { backgroundColor: COLORS.accent + '1A' }]}>
              <Ionicons name="briefcase" size={22} color={COLORS.accent} />
            </View>
            <Text style={styles.quickText}>Clients</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.quick} onPress={() => router.push('/admin/customers')} testID="quick-customers">
            <View style={[styles.quickIconBox, { backgroundColor: COLORS.accent + '1A' }]}>
              <Ionicons name="people" size={22} color={COLORS.accent} />
            </View>
            <Text style={styles.quickText}>Customers</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.quick} onPress={() => router.push('/admin/categories')} testID="quick-categories">
            <View style={[styles.quickIconBox, { backgroundColor: COLORS.accent + '1A' }]}>
              <Ionicons name="grid" size={22} color={COLORS.accent} />
            </View>
            <Text style={styles.quickText}>Categories</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.quick} onPress={() => router.push('/admin/stats/appointments')} testID="quick-appts">
            <View style={[styles.quickIconBox, { backgroundColor: COLORS.primary + '1A' }]}>
              <Ionicons name="calendar" size={22} color={COLORS.primary} />
            </View>
            <Text style={styles.quickText}>Appointments</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.quick} onPress={() => router.push('/admin/subscription')} testID="quick-subscription">
            <View style={[styles.quickIconBox, { backgroundColor: COLORS.primary + '1A' }]}>
              <Ionicons name="card" size={22} color={COLORS.primary} />
            </View>
            <Text style={styles.quickText}>Subscriptions</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.quick} onPress={() => router.push('/admin/tools')} testID="quick-tools">
            <View style={[styles.quickIconBox, { backgroundColor: COLORS.primary + '1A' }]}>
              <Ionicons name="construct" size={22} color={COLORS.primary} />
            </View>
            <Text style={styles.quickText}>Broadcasts</Text>
          </TouchableOpacity>
        </View>

        <Text style={styles.overall}>Total appointments across system: <Text style={styles.overallBold}>{stats?.appointments.total ?? 0}</Text></Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.background },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  container: { padding: SPACING.lg, gap: SPACING.md, paddingBottom: SPACING.xl * 2 },
  headRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md },
  brandFrame: { padding: 4, borderRadius: 16, backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border },
  title: { fontSize: 22, fontWeight: '700', color: COLORS.primary },
  sub: { fontSize: 12, color: COLORS.textMuted, marginTop: 2 },
  logoutBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: COLORS.statusDelayedBg, alignItems: 'center', justifyContent: 'center' },
  kpiRow: { flexDirection: 'row', gap: SPACING.sm },
  kpi: {
    flex: 1, padding: SPACING.md, borderRadius: RADIUS.card,
    backgroundColor: '#DEE8FF', alignItems: 'center', gap: 4, position: 'relative',
  },
  kpiArrow: { position: 'absolute', top: 6, right: 6 },
  kpiNum: { fontSize: 28, fontWeight: '800', color: '#1A3A8C' },
  kpiLabel: { fontSize: 10, letterSpacing: 1.2, color: COLORS.textMuted, fontWeight: '700' },
  card: { backgroundColor: COLORS.surface, padding: SPACING.md, borderRadius: RADIUS.card, borderWidth: 1, borderColor: COLORS.border, gap: SPACING.sm },
  cardTitle: { fontSize: 16, fontWeight: '700', color: COLORS.primary },
  cardSub: { fontSize: 11, color: COLORS.textMuted, marginTop: -4 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  miniRow: { flexDirection: 'row', gap: SPACING.sm },
  mini: { flex: 1, padding: SPACING.sm, backgroundColor: COLORS.surfaceMuted, borderRadius: RADIUS.input, alignItems: 'center', gap: 2 },
  miniNum: { fontSize: 22, fontWeight: '700', color: COLORS.primary },
  miniLabel: { fontSize: 10, color: COLORS.textMuted, letterSpacing: 1, fontWeight: '700' },
  row: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, paddingVertical: 8, borderTopWidth: 1, borderTopColor: COLORS.border },
  rank: { width: 32, height: 32, borderRadius: 16, backgroundColor: COLORS.primary, alignItems: 'center', justifyContent: 'center' },
  rankText: { color: '#fff', fontSize: 11, fontWeight: '700' },
  rowTitle: { fontSize: 14, color: COLORS.primary, fontWeight: '600' },
  rowSub: { fontSize: 11, color: COLORS.textMuted, marginTop: 2, textTransform: 'capitalize' },
  count: { fontSize: 18, color: COLORS.accent, fontWeight: '800' },
  empty: { fontSize: 13, color: COLORS.textMuted, fontStyle: 'italic', textAlign: 'center', paddingVertical: 12 },
  sectionLabel: { fontSize: 11, letterSpacing: 1.8, color: COLORS.textMuted, fontWeight: '800', marginTop: 4 },
  quickRow: { flexDirection: 'row', gap: SPACING.sm, flexWrap: 'wrap' },
  quick: {
    width: '31%',
    padding: SPACING.md,
    borderRadius: RADIUS.card,
    backgroundColor: COLORS.surface,
    borderWidth: 1, borderColor: COLORS.border,
    alignItems: 'center', gap: 8,
  },
  quickIconBox: {
    width: 44, height: 44, borderRadius: 14,
    alignItems: 'center', justifyContent: 'center',
  },
  quickText: { fontSize: 11, color: COLORS.primary, fontWeight: '700', textAlign: 'center' },
  overall: { fontSize: 12, color: COLORS.textMuted, textAlign: 'center', marginTop: 8 },
  overallBold: { color: COLORS.accent, fontWeight: '800' },
});
