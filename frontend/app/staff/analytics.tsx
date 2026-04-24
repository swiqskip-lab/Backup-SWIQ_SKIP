import React, { useCallback, useState } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator, RefreshControl,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter, useFocusEffect } from 'expo-router';
import Svg, { Rect, G, Line, Text as SvgText, Circle, Path } from 'react-native-svg';
import { apiRequest, useAuth } from '../../auth';
import { COLORS, SPACING, RADIUS } from '../../theme';

const W = 340;

export default function StaffAnalytics() {
  const { token } = useAuth();
  const router = useRouter();
  const [data, setData] = useState<any>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [days, setDays] = useState(14);

  const load = useCallback(async () => {
    try {
      const r = await apiRequest(`/staff/analytics?days=${days}`, { method: 'GET' }, token);
      setData(r);
    } catch (e) {
      // silent
    } finally { setRefreshing(false); }
  }, [token, days]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  if (!data) {
    return <SafeAreaView style={styles.safe}><View style={styles.center}><ActivityIndicator size="large" color={COLORS.primary} /></View></SafeAreaView>;
  }

  const totals = data.totals || {};
  const daily: Array<{ date: string; booked: number; completed: number; cancelled: number; skipped: number }> = data.daily || [];
  const byStatus: Record<string, number> = data.by_status || {};
  const hourHeat: Record<string, number> = data.hour_heatmap || {};
  const topCustomers: Array<{ name: string; count: number }> = data.top_customers || [];
  const cancelReasons: Array<{ reason: string; count: number }> = data.cancel_reasons || [];

  // Max for bar chart
  const maxDaily = Math.max(1, ...daily.map((d) => d.booked));
  const barChartH = 180;
  const barChartW = W - 20;
  const barGap = 4;
  const barW = Math.max(6, (barChartW - barGap * (daily.length - 1)) / daily.length);

  // Donut data for status
  const donutTotal = Object.values(byStatus).reduce((a, b) => a + b, 0) || 1;
  const donutSegments = Object.entries(byStatus).map(([k, v]) => ({
    key: k,
    value: v,
    color:
      k === 'done' ? '#1F6B3A' :
      k === 'cancelled' ? COLORS.statusDelayed :
      k === 'skipped' ? '#8B6B00' :
      k === 'waiting' || k === 'scheduled' ? COLORS.accent :
      COLORS.primary,
  }));
  // Build donut path
  const cx = 70, cy = 70, rOut = 60, rIn = 38;
  let cursor = 0;
  const donutPaths = donutSegments.map((s) => {
    const a0 = (cursor / donutTotal) * 2 * Math.PI - Math.PI / 2;
    const a1 = ((cursor + s.value) / donutTotal) * 2 * Math.PI - Math.PI / 2;
    cursor += s.value;
    const large = a1 - a0 > Math.PI ? 1 : 0;
    const xOut0 = cx + rOut * Math.cos(a0), yOut0 = cy + rOut * Math.sin(a0);
    const xOut1 = cx + rOut * Math.cos(a1), yOut1 = cy + rOut * Math.sin(a1);
    const xIn0 = cx + rIn * Math.cos(a0), yIn0 = cy + rIn * Math.sin(a0);
    const xIn1 = cx + rIn * Math.cos(a1), yIn1 = cy + rIn * Math.sin(a1);
    return {
      color: s.color,
      key: s.key,
      value: s.value,
      d: `M ${xOut0} ${yOut0} A ${rOut} ${rOut} 0 ${large} 1 ${xOut1} ${yOut1} L ${xIn1} ${yIn1} A ${rIn} ${rIn} 0 ${large} 0 ${xIn0} ${yIn0} Z`,
    };
  });

  // Hour heatmap
  const hours = Array.from({ length: 24 }, (_, h) => h);
  const maxHour = Math.max(1, ...Object.values(hourHeat));

  const onRefresh = async () => { setRefreshing(true); load(); };

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.container} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}>
        <View style={styles.header}>
          <TouchableOpacity onPress={() => router.back()} testID="analytics-back"><Ionicons name="arrow-back" size={22} color={COLORS.primary} /></TouchableOpacity>
          <Text style={styles.title}>Analytics</Text>
          <View style={{ width: 22 }} />
        </View>

        {/* Range pills */}
        <View style={styles.rangeRow}>
          {[7, 14, 30].map((d) => (
            <TouchableOpacity key={d} testID={`analytics-range-${d}`} onPress={() => setDays(d)} style={[styles.rangePill, days === d && styles.rangePillActive]}>
              <Text style={[styles.rangeText, days === d && { color: '#fff' }]}>Last {d}d</Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* Big totals */}
        <View style={styles.kpiRow}>
          <Kpi label="Booked" value={totals.booked || 0} bg="#EAF2FF" fg={COLORS.primary} icon="calendar" />
          <Kpi label="Completed" value={totals.completed || 0} bg="#E0F7E9" fg="#1F6B3A" icon="checkmark-circle" />
          <Kpi label="Cancelled" value={totals.cancelled || 0} bg={COLORS.statusDelayedBg} fg={COLORS.statusDelayed} icon="close-circle" />
          <Kpi label="Pending" value={totals.pending || 0} bg="#FFF3D6" fg="#8B6B00" icon="hourglass" />
        </View>

        {/* Daily bookings chart */}
        <Text style={styles.section}>DAILY BOOKINGS · LAST {days} DAYS</Text>
        <View style={styles.card}>
          <Svg width={barChartW} height={barChartH + 30}>
            <G>
              {daily.map((d, i) => {
                const h = (d.booked / maxDaily) * barChartH;
                const x = i * (barW + barGap);
                const y = barChartH - h;
                return (
                  <G key={d.date}>
                    <Rect x={x} y={y} width={barW} height={h || 0} rx={3} fill={COLORS.primary} opacity={0.9} />
                    {d.cancelled > 0 ? (
                      <Rect x={x} y={barChartH - (d.cancelled / maxDaily) * barChartH} width={barW} height={(d.cancelled / maxDaily) * barChartH} rx={3} fill={COLORS.statusDelayed} />
                    ) : null}
                  </G>
                );
              })}
              <Line x1={0} y1={barChartH} x2={barChartW} y2={barChartH} stroke="#C9D2D8" strokeWidth={1} />
              {daily.filter((_, i) => i % Math.ceil(days / 7) === 0).map((d, i) => (
                <SvgText
                  key={d.date}
                  x={(daily.indexOf(d)) * (barW + barGap) + barW / 2}
                  y={barChartH + 14}
                  fill="#8A9BA8"
                  fontSize={9}
                  textAnchor="middle"
                >
                  {d.date.slice(5)}
                </SvgText>
              ))}
            </G>
          </Svg>
          <View style={styles.legendRow}>
            <LegendDot color={COLORS.primary} label="Booked" />
            <LegendDot color={COLORS.statusDelayed} label="Cancelled" />
          </View>
        </View>

        {/* Status donut */}
        {donutTotal > 0 ? (
          <>
            <Text style={styles.section}>STATUS BREAKDOWN</Text>
            <View style={[styles.card, { flexDirection: 'row', gap: 12 }]}>
              <Svg width={140} height={140}>
                {donutPaths.map((p) => (
                  <Path key={p.key} d={p.d} fill={p.color} />
                ))}
                <SvgText x={70} y={68} textAnchor="middle" fontSize={18} fontWeight="700" fill={COLORS.primary}>{donutTotal}</SvgText>
                <SvgText x={70} y={84} textAnchor="middle" fontSize={9} fill={COLORS.textMuted}>TOTAL</SvgText>
              </Svg>
              <View style={{ flex: 1, gap: 6 }}>
                {donutSegments.map((s) => (
                  <View key={s.key} style={styles.legendFull}>
                    <View style={[styles.dot, { backgroundColor: s.color }]} />
                    <Text style={styles.legendLabel}>{s.key}</Text>
                    <Text style={styles.legendVal}>{s.value}</Text>
                  </View>
                ))}
              </View>
            </View>
          </>
        ) : null}

        {/* Hour heatmap */}
        <Text style={styles.section}>BOOKING HOURS</Text>
        <View style={styles.card}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4 }}>
            {hours.map((h) => {
              const c = hourHeat[String(h)] || 0;
              const intensity = c === 0 ? 0.06 : 0.25 + 0.75 * (c / maxHour);
              return (
                <View key={h} style={[styles.heatCell, { backgroundColor: `rgba(12,27,41,${intensity})` }]}>
                  <Text style={[styles.heatText, intensity > 0.5 && { color: '#fff' }]}>{h}</Text>
                  <Text style={[styles.heatCount, intensity > 0.5 && { color: '#fff' }]}>{c || ''}</Text>
                </View>
              );
            })}
          </View>
        </View>

        {/* Top customers */}
        {topCustomers.length > 0 ? (
          <>
            <Text style={styles.section}>TOP CUSTOMERS</Text>
            <View style={styles.card}>
              {topCustomers.map((c, i) => (
                <View key={c.name + i} style={styles.listRow}>
                  <View style={[styles.rankNum, i === 0 && { backgroundColor: '#FFD54F' }]}>
                    <Text style={[styles.rankText, i === 0 && { color: '#6B4F00' }]}>{i + 1}</Text>
                  </View>
                  <Text style={styles.listName}>{c.name}</Text>
                  <Text style={styles.listCount}>{c.count} visits</Text>
                </View>
              ))}
            </View>
          </>
        ) : null}

        {/* Cancel reasons */}
        {cancelReasons.length > 0 ? (
          <>
            <Text style={styles.section}>CANCELLATION REASONS</Text>
            <View style={styles.card}>
              {cancelReasons.map((r) => (
                <View key={r.reason} style={styles.listRow}>
                  <Ionicons name="close-circle" size={14} color={COLORS.statusDelayed} />
                  <Text style={[styles.listName, { flex: 1 }]} numberOfLines={2}>{r.reason}</Text>
                  <Text style={styles.listCount}>{r.count}x</Text>
                </View>
              ))}
            </View>
          </>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const Kpi = ({ label, value, bg, fg, icon }: any) => (
  <View style={[styles.kpi, { backgroundColor: bg }]}>
    <Ionicons name={icon} size={14} color={fg} />
    <Text style={[styles.kpiVal, { color: fg }]}>{value}</Text>
    <Text style={[styles.kpiLbl, { color: fg }]}>{label.toUpperCase()}</Text>
  </View>
);

const LegendDot = ({ color, label }: any) => (
  <View style={styles.legendRow}>
    <View style={[styles.dot, { backgroundColor: color }]} />
    <Text style={styles.legendLabel}>{label}</Text>
  </View>
);

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.background },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  container: { padding: SPACING.md, gap: SPACING.sm, paddingBottom: SPACING.xl * 2 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontSize: 18, fontWeight: '700', color: COLORS.primary },
  section: { fontSize: 11, letterSpacing: 1.5, color: COLORS.textMuted, fontWeight: '800', marginTop: SPACING.md },
  card: { backgroundColor: COLORS.surface, borderRadius: RADIUS.card, padding: SPACING.md, borderWidth: 1, borderColor: COLORS.border },
  rangeRow: { flexDirection: 'row', gap: 8 },
  rangePill: { paddingHorizontal: 14, paddingVertical: 6, borderRadius: RADIUS.pill, backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border },
  rangePillActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  rangeText: { fontSize: 11, fontWeight: '700', color: COLORS.textMain },
  kpiRow: { flexDirection: 'row', gap: 6 },
  kpi: { flex: 1, padding: 8, borderRadius: RADIUS.card, alignItems: 'center', gap: 2 },
  kpiVal: { fontSize: 22, fontWeight: '800' },
  kpiLbl: { fontSize: 9, letterSpacing: 1, fontWeight: '800' },
  legendRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8 },
  legendFull: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  legendLabel: { fontSize: 11, color: COLORS.textMain, textTransform: 'capitalize', flex: 1 },
  legendVal: { fontSize: 12, fontWeight: '700', color: COLORS.primary },
  heatCell: { width: 50, height: 44, borderRadius: 4, alignItems: 'center', justifyContent: 'center', gap: 1 },
  heatText: { fontSize: 9, color: COLORS.textMuted, fontWeight: '700' },
  heatCount: { fontSize: 11, color: COLORS.primary, fontWeight: '700' },
  listRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, borderTopWidth: 1, borderTopColor: COLORS.border },
  rankNum: { width: 24, height: 24, borderRadius: 12, backgroundColor: COLORS.surfaceMuted, alignItems: 'center', justifyContent: 'center' },
  rankText: { fontSize: 12, fontWeight: '800', color: COLORS.primary },
  listName: { fontSize: 13, color: COLORS.primary, fontWeight: '600', flex: 1 },
  listCount: { fontSize: 12, color: COLORS.accent, fontWeight: '700' },
});
