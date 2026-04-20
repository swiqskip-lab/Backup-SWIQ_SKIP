import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Image,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { apiRequest, BACKEND, useAuth } from '../../auth';
import { COLORS, SPACING, RADIUS } from '../../theme';

export default function ServiceDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { token, user } = useAuth();
  const [service, setService] = useState<any>(null);
  const [snap, setSnap] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [booking, setBooking] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [slots, setSlots] = useState<any[]>([]);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [selectedSlot, setSelectedSlot] = useState<string | null>(null);

  const next30Days = React.useMemo(() => {
    const arr: Date[] = [];
    const today = new Date();
    for (let i = 0; i < 30; i++) {
      const d = new Date(today);
      d.setDate(today.getDate() + i);
      arr.push(d);
    }
    return arr;
  }, []);

  const loadSlots = async (iso: string) => {
    setSelectedDate(iso);
    setSelectedSlot(null);
    setSlotsLoading(true);
    try {
      const res = await apiRequest(`/services/${id}/slots?date=${iso}`, { method: 'GET' }, token);
      setSlots(res.available ? res.slots : []);
    } catch {
      setSlots([]);
    } finally {
      setSlotsLoading(false);
    }
  };

  useEffect(() => {
    (async () => {
      try {
        const [s, q] = await Promise.all([
          apiRequest(`/services/${id}`, { method: 'GET' }, token),
          apiRequest(`/services/${id}/queue`, { method: 'GET' }, token),
        ]);
        setService(s);
        setSnap(q);
      } catch (e: any) {
        Alert.alert('Error', e.message);
      } finally {
        setLoading(false);
      }
    })();
  }, [id, token]);

  useEffect(() => {
    if (!id) return;
    const wsUrl = BACKEND.replace(/^http/, 'ws') + `/api/ws/queue/${id}`;
    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;
    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg.type === 'queue_update') setSnap(msg.data);
      } catch {}
    };
    return () => ws.close();
  }, [id]);

  const onBook = async () => {
    setBooking(true);
    try {
      const body: any = { service_id: id, phone: (user as any)?.phone || '' };
      if (selectedDate && selectedSlot) {
        body.scheduled_date = selectedDate;
        body.scheduled_time = selectedSlot;
      }
      await apiRequest('/appointments', {
        method: 'POST',
        body: JSON.stringify(body),
      }, token);
      const msg = selectedDate ? `Booked for ${selectedDate} at ${selectedSlot}.` : 'You have joined the live queue.';
      Alert.alert('Booked!', msg, [
        { text: 'OK', onPress: () => router.replace(selectedDate ? '/(tabs)/appointments' : '/(tabs)/queue') },
      ]);
    } catch (e: any) {
      Alert.alert('Could not book', e.message);
    } finally {
      setBooking(false);
    }
  };

  if (loading || !service) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.center}><ActivityIndicator size="large" color={COLORS.primary} /></View>
      </SafeAreaView>
    );
  }

  const waiting = snap?.waiting_count ?? 0;
  const etaForNew = (waiting + 1) * service.avg_minutes_per_person;
  const status = snap?.status || service.status;
  const statusMap: any = {
    running: { bg: COLORS.statusRunningBg, fg: COLORS.statusRunning, label: 'Running' },
    paused: { bg: COLORS.statusPausedBg, fg: COLORS.statusPaused, label: 'Paused' },
    closed: { bg: COLORS.statusDelayedBg, fg: COLORS.statusDelayed, label: 'Closed' },
  };
  const sb = statusMap[status] || statusMap.running;

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={styles.container}>
        <TouchableOpacity testID="service-back-btn" onPress={() => router.back()} style={styles.backBtn}>
          <Ionicons name="arrow-back" size={22} color={COLORS.primary} />
        </TouchableOpacity>

        <Image source={{ uri: service.image_url }} style={styles.img} />

        <View style={styles.body}>
          <View style={[styles.pill, { backgroundColor: sb.bg, borderColor: sb.fg + '33' }]}>
            <View style={[styles.dot, { backgroundColor: sb.fg }]} />
            <Text style={[styles.pillText, { color: sb.fg }]}>{sb.label}</Text>
          </View>

          <Text style={styles.title}>{service.name}</Text>
          <Text style={styles.provider}>with {service.provider_name}</Text>
          <Text style={styles.location}>{service.location}</Text>

          {service.client_code ? (
            <View style={styles.codeCard}>
              <View style={{ flex: 1 }}>
                <Text style={styles.codeLabel}>PROVIDER CODE</Text>
                <Text style={styles.codeValue} testID="service-client-code">{service.client_code}</Text>
                <Text style={styles.codeHint}>Share so others can book instantly</Text>
              </View>
              <Image
                source={{ uri: `https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(service.client_code)}` }}
                style={styles.qr}
              />
              <TouchableOpacity
                testID="service-copy-code"
                style={styles.copyBtn}
                onPress={async () => {
                  await Clipboard.setStringAsync(service.client_code);
                  Alert.alert('Copied', `Code ${service.client_code} copied to clipboard`);
                }}
              >
                <Ionicons name="copy-outline" size={18} color={COLORS.primary} />
              </TouchableOpacity>
            </View>
          ) : null}

          <Text style={styles.desc}>{service.description}</Text>

          <View style={styles.statRow}>
            <View style={styles.statCard}>
              <Text style={styles.statLabel}>IN QUEUE</Text>
              <Text style={styles.statValue} testID="service-waiting-count">{waiting}</Text>
            </View>
            <View style={styles.statCard}>
              <Text style={styles.statLabel}>YOUR ETA</Text>
              <Text style={styles.statValue}>~{etaForNew}m</Text>
            </View>
            <View style={styles.statCard}>
              <Text style={styles.statLabel}>AVG</Text>
              <Text style={styles.statValue}>{service.avg_minutes_per_person}m</Text>
            </View>
          </View>

          {snap?.now_serving ? (
            <View style={styles.nowServing}>
              <Text style={styles.nsLabel}>NOW SERVING</Text>
              <Text style={styles.nsValue}>Token #{snap.now_serving.queue_number}</Text>
            </View>
          ) : null}

          <Text style={styles.desc}>{service.description}</Text>

          <View style={styles.calendarBox}>
            <View style={styles.calendarHeader}>
              <Text style={styles.calTitle}>BOOK AHEAD · NEXT 30 DAYS</Text>
              {selectedDate ? (
                <TouchableOpacity onPress={() => { setSelectedDate(null); setSlots([]); setSelectedSlot(null); }}>
                  <Text style={styles.clearText}>Clear</Text>
                </TouchableOpacity>
              ) : null}
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
              {next30Days.map((d) => {
                const iso = d.toISOString().slice(0, 10);
                const unavail = (service.unavailable_dates || []).includes(iso);
                const active = selectedDate === iso;
                return (
                  <TouchableOpacity
                    key={iso}
                    testID={`cal-date-${iso}`}
                    disabled={unavail}
                    onPress={() => loadSlots(iso)}
                    style={[styles.dateCell, active && styles.dateCellActive, unavail && styles.dateCellDisabled]}
                  >
                    <Text style={[styles.dateDow, active && { color: '#fff' }]}>
                      {d.toLocaleDateString('en', { weekday: 'short' }).toUpperCase()}
                    </Text>
                    <Text style={[styles.dateNum, active && { color: '#fff' }, unavail && { textDecorationLine: 'line-through' }]}>
                      {d.getDate()}
                    </Text>
                    <Text style={[styles.dateMon, active && { color: '#fff' }]}>
                      {d.toLocaleDateString('en', { month: 'short' }).toUpperCase()}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            {selectedDate && slots.length > 0 ? (
              <View style={styles.slotsGrid}>
                {slots.map((s: any) => {
                  const active = selectedSlot === s.time;
                  return (
                    <TouchableOpacity
                      key={s.time}
                      testID={`slot-${s.time}`}
                      disabled={!s.available}
                      onPress={() => setSelectedSlot(s.time)}
                      style={[styles.slotCell, active && styles.slotCellActive, !s.available && styles.slotCellDisabled]}
                    >
                      <Text style={[styles.slotTime, active && { color: '#fff' }, !s.available && { color: COLORS.textMuted }]}>
                        {s.time}
                      </Text>
                      {!s.available ? <Text style={styles.slotBooked}>Full</Text> : null}
                    </TouchableOpacity>
                  );
                })}
              </View>
            ) : null}

            {selectedDate && slots.length === 0 && !slotsLoading ? (
              <Text style={styles.slotEmpty}>Provider is unavailable on this date.</Text>
            ) : null}
            {slotsLoading ? <ActivityIndicator color={COLORS.primary} style={{ marginTop: SPACING.md }} /> : null}
          </View>

          <TouchableOpacity
            testID="service-book-btn"
            style={[styles.bookBtn, (status === 'closed' || booking) && { opacity: 0.5 }]}
            onPress={onBook}
            disabled={status === 'closed' || booking}
          >
            {booking ? <ActivityIndicator color="#fff" /> : (
              <Text style={styles.bookBtnText}>
                {status === 'closed' ? 'Service closed' :
                  selectedDate && selectedSlot ? `Book ${selectedDate} at ${selectedSlot}` :
                  `Join live queue · Token #${(snap?.queue?.length ?? 0) + 1}`}
              </Text>
            )}
          </TouchableOpacity>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.background },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  container: { paddingBottom: SPACING.xl * 2 },
  backBtn: {
    position: 'absolute', top: SPACING.md, left: SPACING.md, zIndex: 2,
    backgroundColor: 'rgba(255,255,255,0.9)', width: 40, height: 40,
    borderRadius: 20, alignItems: 'center', justifyContent: 'center',
  },
  img: { width: '100%', height: 240 },
  body: { padding: SPACING.lg, gap: SPACING.sm },
  pill: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 4, borderRadius: RADIUS.pill, borderWidth: 1 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  pillText: { fontSize: 11, fontWeight: '600' },
  title: { fontSize: 28, fontWeight: '500', color: COLORS.primary, letterSpacing: -0.5, marginTop: 4 },
  provider: { fontSize: 15, color: COLORS.textMain },
  location: { fontSize: 13, color: COLORS.textMuted },
  desc: { fontSize: 14, color: COLORS.textMain, lineHeight: 20, marginTop: SPACING.sm },
  statRow: { flexDirection: 'row', gap: SPACING.sm, marginTop: SPACING.md },
  statCard: {
    flex: 1, padding: SPACING.md,
    backgroundColor: COLORS.surface, borderRadius: RADIUS.input,
    borderWidth: 1, borderColor: COLORS.border, alignItems: 'center',
  },
  statLabel: { fontSize: 10, letterSpacing: 1.5, color: COLORS.textMuted, fontWeight: '700' },
  statValue: { fontSize: 20, fontWeight: '600', color: COLORS.primary, marginTop: 4 },
  nowServing: {
    flexDirection: 'row', justifyContent: 'space-between',
    padding: SPACING.md, backgroundColor: COLORS.surfaceMuted,
    borderRadius: RADIUS.input, marginTop: SPACING.md,
  },
  nsLabel: { fontSize: 11, color: COLORS.textMuted, letterSpacing: 1.5, fontWeight: '700' },
  nsValue: { fontSize: 15, fontWeight: '600', color: COLORS.accent },
  bookBtn: {
    backgroundColor: COLORS.primary, borderRadius: RADIUS.pill,
    paddingVertical: 16, alignItems: 'center', marginTop: SPACING.lg,
  },
  bookBtnText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  codeCard: {
    flexDirection: 'row', alignItems: 'center', gap: SPACING.md,
    backgroundColor: COLORS.surfaceMuted,
    padding: SPACING.md, borderRadius: RADIUS.input,
    marginTop: SPACING.sm, position: 'relative',
  },
  codeLabel: { fontSize: 10, letterSpacing: 2, color: COLORS.textMuted, fontWeight: '700' },
  codeValue: { fontSize: 24, fontWeight: '800', color: COLORS.primary, letterSpacing: 2, marginTop: 4 },
  codeHint: { fontSize: 11, color: COLORS.textMuted, marginTop: 2 },
  qr: { width: 64, height: 64, backgroundColor: '#fff', borderRadius: 6 },
  copyBtn: {
    position: 'absolute', top: 8, right: 8,
    width: 32, height: 32, borderRadius: 16,
    alignItems: 'center', justifyContent: 'center',
    backgroundColor: COLORS.surface,
  },
  calendarBox: { marginTop: SPACING.md, gap: SPACING.sm },
  calendarHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  calTitle: { fontSize: 11, letterSpacing: 1.5, color: COLORS.textMuted, fontWeight: '700' },
  clearText: { color: COLORS.accent, fontSize: 12, fontWeight: '500' },
  dateCell: {
    width: 60, paddingVertical: 10, alignItems: 'center',
    borderRadius: RADIUS.input, borderWidth: 1, borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
  },
  dateCellActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  dateCellDisabled: { backgroundColor: COLORS.surfaceMuted, borderStyle: 'dashed' },
  dateDow: { fontSize: 10, letterSpacing: 1, color: COLORS.textMuted, fontWeight: '600' },
  dateNum: { fontSize: 20, fontWeight: '700', color: COLORS.primary, marginTop: 2 },
  dateMon: { fontSize: 10, color: COLORS.textMuted, marginTop: 2 },
  slotsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: SPACING.sm },
  slotCell: {
    paddingHorizontal: 12, paddingVertical: 8,
    borderRadius: RADIUS.pill, borderWidth: 1, borderColor: COLORS.border,
    backgroundColor: COLORS.surface, alignItems: 'center',
  },
  slotCellActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  slotCellDisabled: { backgroundColor: COLORS.surfaceMuted },
  slotTime: { fontSize: 13, color: COLORS.textMain, fontWeight: '500' },
  slotBooked: { fontSize: 9, color: COLORS.textMuted, marginTop: 2 },
  slotEmpty: { color: COLORS.textMuted, fontSize: 13, marginTop: SPACING.md, textAlign: 'center' },
});
