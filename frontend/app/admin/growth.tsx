import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator, RefreshControl } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter, useFocusEffect } from 'expo-router';
import Svg, { Rect, Line, Text as SvgText, G } from 'react-native-svg';
import { apiRequest, useAuth, BACKEND } from '../../auth';
import { COLORS, SPACING, RADIUS } from '../../theme';
import { downloadAdminCsv } from '../../utils/csvExport';

type Gran = 'day' | 'month' | 'year';

interface GrowthData {
  granularity: Gran;
  buckets: string[];
  new_customers: number[];
  new_clients: number[];
  appointments: number[];
  completed: number[];
  cancelled: number[];
  totals: {
    customers: number;
    clients: number;
    appointments: number;
    completed: number;
    cancelled: number;
    all_customers: number;
    all_clients: number;
  };
}

const CHART_W = 340;
const CHART_H = 200;
const CHART_PAD_X = 28;
const CHART_PAD_Y = 24;

export default function AdminGrowth() {
  const { token } = useAuth();
  const router = useRouter();
  const [gran, setGran] = useState<Gran>('day');
  const [days, setDays] = useState<DayPreset>(7);
  const [data, setData] = useState<GrowthData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await apiRequest(`/admin/analytics/growth?granularity=${gran}&days=${days}`, { method: 'GET' }, token);
      setData(res);
    } catch (e: any) {
      console.log('growth err', e.message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [gran, days, token]);

  useFocusEffect(useCallback(() => { load(); }, [load]));
  useEffect(() => { load(); }, [load]);

  const exportCsv = () => downloadAdminCsv('growth', token, BACKEND, `granularity=${gran}&days=${days}`);

  if (loading || !data) {
    return <SafeAreaView style={styles.safe}><View style={styles.center}><ActivityIndicator color={COLORS.primary} /></View></SafeAreaView>;
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.head}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn} testID="growth-back">
          <Ionicons name="arrow-back" size={20} color={COLORS.primary} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Growth analytics</Text>
          <Text style={styles.sub}>New customers, clients and appointments over time</Text>
        </View>
        <TouchableOpacity onPress={exportCsv} style={styles.exportBtn} testID="growth-export">
          <Ionicons name="download-outline" size={18} color={COLORS.accent} />
        </TouchableOpacity>
      </View>

      <View style={styles.granRow}>
        {(['day', 'month', 'year'] as Gran[]).map((g) => (
          <TouchableOpacity
            key={g}
            onPress={() => setGran(g)}
            style={[styles.granChip, gran === g && styles.granChipActive]}
            testID={`growth-gran-${g}`}
          >
            <Text style={[styles.granText, gran === g && styles.granTextActive]}>
              {g === 'day' ? `Last ${days}d` : g === 'month' ? 'Months (12)' : 'Years (5)'}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {gran === 'day' ? (
        <View style={styles.dayPresetRow}>
          <Text style={styles.dayPresetLabel}>Window:</Text>
          {([1, 7, 15, 30] as DayPreset[]).map((d) => (
            <TouchableOpacity
              key={d}
              onPress={() => setDays(d)}
              style={[styles.dayPresetChip, days === d && styles.dayPresetChipActive]}
              testID={`growth-days-${d}`}
            >
              <Text style={[styles.dayPresetText, days === d && styles.dayPresetTextActive]}>
                {d === 1 ? 'Today' : `${d}d`}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      ) : null}

      <ScrollView
        contentContainerStyle={styles.container}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} />}
      >
        {/* Overview tiles */}
        <View style={styles.statRow}>
          <Tile label="NEW CUSTOMERS" value={data.totals.customers} total={data.totals.all_customers} color={COLORS.statusRunning} />
          <Tile label="NEW CLIENTS" value={data.totals.clients} total={data.totals.all_clients} color={COLORS.accent} />
        </View>
        <View style={styles.statRow}>
          <Tile label="APPOINTMENTS" value={data.totals.appointments} color={COLORS.primary} />
          <Tile label="COMPLETED" value={data.totals.completed} color={COLORS.statusRunning} />
          <Tile label="CANCELLED" value={data.totals.cancelled} color={COLORS.statusDelayed} />
        </View>

        {/* New customers chart */}
        <ChartCard
          title="New customers"
          subtitle={`${data.totals.customers} in this period · ${data.totals.all_customers} total all-time`}
          color={COLORS.statusRunning}
          buckets={data.buckets}
          values={data.new_customers}
          onOpenDetail={() => router.push('/admin/customers')}
        />

        {/* New clients chart */}
        <ChartCard
          title="New clients"
          subtitle={`${data.totals.clients} in this period · ${data.totals.all_clients} total all-time`}
          color={COLORS.accent}
          buckets={data.buckets}
          values={data.new_clients}
          onOpenDetail={() => router.push('/admin/clients')}
        />

        {/* Appointments / Completed / Cancelled chart */}
        <ChartCard
          title="Appointments activity"
          subtitle={`${data.totals.appointments} booked · ${data.totals.completed} done · ${data.totals.cancelled} cancelled`}
          color={COLORS.primary}
          buckets={data.buckets}
          values={data.appointments}
          extra={[
            { values: data.completed, color: COLORS.statusRunning, label: 'completed' },
            { values: data.cancelled, color: COLORS.statusDelayed, label: 'cancelled' },
          ]}
          onOpenDetail={() => router.push('/admin/stats/appointments')}
        />

        {/* Detailed exports */}
        <Text style={styles.sectionLabel}>DETAILED REPORTS (EXCEL / CSV)</Text>
        <View style={styles.card}>
          <ExportRow label="Growth (this period)" sub="Time-series: new customers / clients / appts" onPress={exportCsv} />
          <ExportRow label="All customers + contacts" sub="name · email · phone · address · counts" onPress={() => downloadAdminCsv('customers', token, BACKEND)} divider />
          <ExportRow label="All clients + subscriptions" sub="staff · services · plan · expiry" onPress={() => downloadAdminCsv('clients', token, BACKEND)} divider />
          <ExportRow label="All appointments" sub="full history with cancellation reasons" onPress={() => downloadAdminCsv('appointments', token, BACKEND)} divider />
          <ExportRow label="Subscribed clients" sub="active plans + days-left + contact" onPress={() => downloadAdminCsv('subscribed', token, BACKEND)} divider />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function Tile({ label, value, total, color }: { label: string; value: number; total?: number; color: string }) {
  return (
    <View style={[styles.tile, { borderColor: color + '33' }]}>
      <Text style={[styles.tileValue, { color }]}>{value}</Text>
      <Text style={styles.tileLabel}>{label}</Text>
      {total !== undefined ? <Text style={styles.tileMeta}>of {total}</Text> : null}
    </View>
  );
}

interface ExtraSeries { values: number[]; color: string; label: string }
function ChartCard({
  title, subtitle, color, buckets, values, extra, onOpenDetail,
}: {
  title: string; subtitle: string; color: string;
  buckets: string[]; values: number[];
  extra?: ExtraSeries[];
  onOpenDetail?: () => void;
}) {
  const all = [...values, ...(extra?.flatMap((e) => e.values) || [])];
  const peak = Math.max(1, ...all);
  const w = CHART_W - CHART_PAD_X * 2;
  const h = CHART_H - CHART_PAD_Y * 2;
  const n = buckets.length;
  const barW = Math.max(3, (w / n) - 2);
  // Axis label tick indices (first, middle, last) so it never overlaps
  const ticks = [0, Math.floor(n / 2), n - 1].filter((v, i, a) => a.indexOf(v) === i);

  return (
    <TouchableOpacity
      activeOpacity={onOpenDetail ? 0.8 : 1}
      onPress={onOpenDetail}
      style={styles.chartCard}
    >
      <View style={styles.chartHead}>
        <View style={{ flex: 1 }}>
          <Text style={styles.chartTitle}>{title}</Text>
          <Text style={styles.chartSub}>{subtitle}</Text>
        </View>
        {onOpenDetail ? <Ionicons name="chevron-forward" size={18} color={COLORS.textMuted} /> : null}
      </View>

      <Svg width={CHART_W} height={CHART_H}>
        {/* grid */}
        {[0, 0.5, 1].map((p) => (
          <Line
            key={p}
            x1={CHART_PAD_X}
            x2={CHART_W - CHART_PAD_X}
            y1={CHART_PAD_Y + h * p}
            y2={CHART_PAD_Y + h * p}
            stroke={COLORS.border}
            strokeWidth={1}
            strokeDasharray={p === 0 || p === 1 ? undefined : '3,3'}
          />
        ))}
        {/* bars */}
        <G>
          {values.map((v, i) => {
            const bh = (v / peak) * h;
            return (
              <Rect
                key={`p-${i}`}
                x={CHART_PAD_X + (w / n) * i + 1}
                y={CHART_PAD_Y + (h - bh)}
                width={barW}
                height={bh}
                rx={2}
                fill={color}
                opacity={0.9}
              />
            );
          })}
          {extra?.map((s, si) => s.values.map((v, i) => {
            const bh = (v / peak) * h;
            return (
              <Rect
                key={`e${si}-${i}`}
                x={CHART_PAD_X + (w / n) * i + 1 + (barW / 3) * si + 1}
                y={CHART_PAD_Y + (h - bh)}
                width={Math.max(2, barW / 3 - 1)}
                height={bh}
                rx={1.5}
                fill={s.color}
                opacity={0.85}
              />
            );
          }))}
        </G>
        {/* X labels */}
        {ticks.map((t) => (
          <SvgText
            key={t}
            x={CHART_PAD_X + (w / n) * t + barW / 2}
            y={CHART_H - 4}
            fontSize={9}
            textAnchor="middle"
            fill={COLORS.textMuted}
          >
            {buckets[t] || ''}
          </SvgText>
        ))}
        {/* Y peak */}
        <SvgText
          x={CHART_PAD_X - 4} y={CHART_PAD_Y + 4}
          fontSize={9} textAnchor="end" fill={COLORS.textMuted}
        >{peak}</SvgText>
      </Svg>

      {/* Legend */}
      <View style={styles.legendRow}>
        <Legend color={color} label={title.toLowerCase()} />
        {extra?.map((e) => <Legend key={e.label} color={e.color} label={e.label} />)}
      </View>
    </TouchableOpacity>
  );
}

function Legend({ color, label }: { color: string; label: string }) {
  return (
    <View style={styles.legendItem}>
      <View style={[styles.legendDot, { backgroundColor: color }]} />
      <Text style={styles.legendText}>{label}</Text>
    </View>
  );
}

function ExportRow({ label, sub, onPress, divider }: { label: string; sub: string; onPress: () => void; divider?: boolean }) {
  return (
    <TouchableOpacity onPress={onPress} style={[styles.exportRow, divider && styles.rowDivider]} activeOpacity={0.6}>
      <View style={[styles.exportIcon, { backgroundColor: COLORS.accent + '1A' }]}>
        <Ionicons name="document-text-outline" size={18} color={COLORS.accent} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.exportTitle}>{label}</Text>
        <Text style={styles.exportSub}>{sub}</Text>
      </View>
      <Ionicons name="download-outline" size={18} color={COLORS.accent} />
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
  exportBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: COLORS.surface, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: COLORS.border },
  title: { fontSize: 18, fontWeight: '700', color: COLORS.primary },
  sub: { fontSize: 11, color: COLORS.textMuted, marginTop: 2 },
  granRow: { flexDirection: 'row', gap: 6, paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm },
  granChip: { flex: 1, alignItems: 'center', paddingVertical: 8, borderRadius: RADIUS.pill, backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border },
  granChipActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  granText: { fontSize: 11, fontWeight: '700', color: COLORS.primary },
  granTextActive: { color: '#fff' },
  dayPresetRow: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: SPACING.md, paddingBottom: SPACING.sm },
  dayPresetLabel: { fontSize: 10, letterSpacing: 1.2, fontWeight: '800', color: COLORS.textMuted },
  dayPresetChip: { flex: 1, alignItems: 'center', paddingVertical: 6, borderRadius: RADIUS.pill, backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border },
  dayPresetChipActive: { backgroundColor: COLORS.accent, borderColor: COLORS.accent },
  dayPresetText: { fontSize: 11, fontWeight: '700', color: COLORS.primary },
  dayPresetTextActive: { color: '#fff' },
  container: { padding: SPACING.md, gap: SPACING.md, paddingBottom: SPACING.xl * 2 },

  statRow: { flexDirection: 'row', gap: SPACING.sm },
  tile: {
    flex: 1, padding: SPACING.sm,
    borderRadius: RADIUS.input,
    backgroundColor: COLORS.surface, borderWidth: 1, alignItems: 'center', gap: 2,
  },
  tileValue: { fontSize: 24, fontWeight: '800' },
  tileLabel: { fontSize: 9, letterSpacing: 1.2, color: COLORS.textMuted, fontWeight: '700' },
  tileMeta: { fontSize: 10, color: COLORS.textMuted },

  chartCard: {
    padding: SPACING.md, backgroundColor: COLORS.surface,
    borderRadius: RADIUS.card, borderWidth: 1, borderColor: COLORS.border, gap: SPACING.sm,
  },
  chartHead: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  chartTitle: { fontSize: 15, fontWeight: '700', color: COLORS.primary },
  chartSub: { fontSize: 11, color: COLORS.textMuted, marginTop: 2 },
  legendRow: { flexDirection: 'row', gap: 12, flexWrap: 'wrap' },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  legendDot: { width: 8, height: 8, borderRadius: 4 },
  legendText: { fontSize: 11, color: COLORS.textMuted, fontWeight: '600' },

  sectionLabel: { fontSize: 10, letterSpacing: 1.8, fontWeight: '800', color: COLORS.textMuted, marginTop: SPACING.md, marginLeft: 4 },
  card: { backgroundColor: COLORS.surface, borderRadius: RADIUS.card, borderWidth: 1, borderColor: COLORS.border, overflow: 'hidden' },
  exportRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, padding: SPACING.md },
  rowDivider: { borderTopWidth: 1, borderTopColor: COLORS.border },
  exportIcon: { width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  exportTitle: { fontSize: 14, fontWeight: '700', color: COLORS.primary },
  exportSub: { fontSize: 11, color: COLORS.textMuted, marginTop: 2 },
});
