import React, { useCallback, useState } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator, RefreshControl,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter, useFocusEffect } from 'expo-router';
import { apiRequest, useAuth } from '../../auth';
import { COLORS, SPACING, RADIUS } from '../../theme';

export default function StaffActivity() {
  const { token } = useAuth();
  const router = useRouter();
  const [events, setEvents] = useState<any[]>([]);
  const [assistants, setAssistants] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [filter, setFilter] = useState<string>('all');

  const load = useCallback(async () => {
    try {
      const r = await apiRequest('/staff/activity?limit=200', { method: 'GET' }, token);
      setEvents(r.events || []);
      setAssistants(r.assistants || []);
    } catch (e) {
      // silent
    } finally { setLoading(false); setRefreshing(false); }
  }, [token]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const relTime = (iso: string) => {
    try {
      const d = new Date(iso);
      const diff = (Date.now() - d.getTime()) / 1000;
      if (diff < 60) return 'just now';
      if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
      if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
      return d.toLocaleString();
    } catch { return ''; }
  };

  const shown = filter === 'all' ? events : events.filter((e) => e.user_id === filter);
  const counts = assistants.map((a) => ({
    ...a,
    count: events.filter((e) => e.user_id === a.user_id).length,
  }));

  if (loading) {
    return <SafeAreaView style={styles.safe}><View style={styles.center}><ActivityIndicator size="large" color={COLORS.primary} /></View></SafeAreaView>;
  }

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView
        contentContainerStyle={styles.container}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); load(); }} />}
      >
        <View style={styles.header}>
          <TouchableOpacity onPress={() => router.back()} testID="activity-back"><Ionicons name="arrow-back" size={22} color={COLORS.primary} /></TouchableOpacity>
          <Text style={styles.title}>Staff Activity</Text>
          <View style={{ width: 22 }} />
        </View>

        <View style={styles.infoCard}>
          <Ionicons name="eye-outline" size={16} color={COLORS.accent} />
          <Text style={styles.infoText}>
            Audit your assistants: sign-ins, dashboard views, and any action they attempt.
          </Text>
        </View>

        {/* Per-assistant totals */}
        <Text style={styles.section}>ASSISTANT OVERVIEW</Text>
        {counts.length === 0 ? (
          <Text style={styles.empty}>You don't have any assistants yet. Add one from Staff Assistants.</Text>
        ) : (
          <View style={styles.asstGrid}>
            {counts.map((a) => (
              <TouchableOpacity
                key={a.user_id}
                testID={`activity-asst-${a.user_id}`}
                style={[styles.asstCard, filter === a.user_id && styles.asstCardActive]}
                onPress={() => setFilter(filter === a.user_id ? 'all' : a.user_id)}
              >
                <View style={styles.avatar}><Ionicons name="person" size={16} color={COLORS.primary} /></View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.asstName} numberOfLines={1}>{a.name}</Text>
                  <Text style={styles.asstEmail} numberOfLines={1}>{a.email}</Text>
                </View>
                <Text style={styles.asstCount}>{a.count}</Text>
              </TouchableOpacity>
            ))}
          </View>
        )}

        {/* Filter pill */}
        {filter !== 'all' ? (
          <TouchableOpacity testID="activity-clear-filter" style={styles.filterPill} onPress={() => setFilter('all')}>
            <Text style={styles.filterText}>Filtered · clear</Text>
            <Ionicons name="close" size={14} color="#fff" />
          </TouchableOpacity>
        ) : null}

        <Text style={styles.section}>EVENT LOG ({shown.length})</Text>
        {shown.length === 0 ? (
          <View style={styles.emptyBig}>
            <Ionicons name="document-text-outline" size={42} color={COLORS.textMuted} />
            <Text style={styles.emptyBigText}>No activity yet.</Text>
            <Text style={styles.emptyBigHint}>Assistants' sign-ins and actions will appear here the moment they happen.</Text>
          </View>
        ) : shown.map((e) => (
          <View key={e.activity_id} style={styles.eventRow}>
            <View style={[styles.eventIcon, e.event_type === 'login' && { backgroundColor: '#E0F7E9' }]}>
              <Ionicons
                name={e.event_type === 'login' ? 'log-in-outline' : 'eye-outline'}
                size={16}
                color={e.event_type === 'login' ? '#1F6B3A' : COLORS.primary}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.eventTitle}>
                {e.user_name} · {e.event_type === 'login' ? 'Signed in' : (e.detail || e.event_type)}
              </Text>
              <Text style={styles.eventMeta}>{relTime(e.created_at)}</Text>
            </View>
          </View>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.background },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  container: { padding: SPACING.md, gap: SPACING.sm, paddingBottom: SPACING.xl * 2 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontSize: 18, fontWeight: '700', color: COLORS.primary },
  section: { fontSize: 11, letterSpacing: 1.5, color: COLORS.textMuted, fontWeight: '800', marginTop: SPACING.md },
  infoCard: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderRadius: RADIUS.card, backgroundColor: '#EAF2FF', borderWidth: 1, borderColor: '#D6E5FA' },
  infoText: { flex: 1, fontSize: 11, color: COLORS.primary, lineHeight: 16 },
  empty: { fontSize: 12, color: COLORS.textMuted, fontStyle: 'italic', textAlign: 'center', paddingVertical: 12 },
  emptyBig: { alignItems: 'center', padding: SPACING.xl, gap: 6 },
  emptyBigText: { fontSize: 16, fontWeight: '600', color: COLORS.primary, marginTop: 8 },
  emptyBigHint: { fontSize: 11, color: COLORS.textMuted, textAlign: 'center' },
  asstGrid: { gap: 6 },
  asstCard: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    padding: 10, backgroundColor: COLORS.surface,
    borderRadius: RADIUS.card, borderWidth: 1, borderColor: COLORS.border,
  },
  asstCardActive: { borderColor: COLORS.primary, backgroundColor: '#EAF2FF' },
  avatar: { width: 32, height: 32, borderRadius: 16, backgroundColor: COLORS.surfaceMuted, alignItems: 'center', justifyContent: 'center' },
  asstName: { fontSize: 13, fontWeight: '700', color: COLORS.primary },
  asstEmail: { fontSize: 10, color: COLORS.textMuted, marginTop: 1 },
  asstCount: { fontSize: 18, fontWeight: '800', color: COLORS.accent, minWidth: 28, textAlign: 'right' },
  filterPill: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    alignSelf: 'flex-start',
    paddingHorizontal: 12, paddingVertical: 6,
    backgroundColor: COLORS.primary, borderRadius: RADIUS.pill,
  },
  filterText: { color: '#fff', fontSize: 11, fontWeight: '700' },
  eventRow: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    padding: 10, backgroundColor: COLORS.surface,
    borderRadius: RADIUS.card, borderWidth: 1, borderColor: COLORS.border,
  },
  eventIcon: { width: 32, height: 32, borderRadius: 16, backgroundColor: COLORS.surfaceMuted, alignItems: 'center', justifyContent: 'center' },
  eventTitle: { fontSize: 13, fontWeight: '600', color: COLORS.primary },
  eventMeta: { fontSize: 10, color: COLORS.textMuted, marginTop: 2 },
});
