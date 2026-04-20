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
  const { token } = useAuth();
  const [service, setService] = useState<any>(null);
  const [snap, setSnap] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [booking, setBooking] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);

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
      await apiRequest('/appointments', {
        method: 'POST',
        body: JSON.stringify({ service_id: id }),
      }, token);
      Alert.alert('Booked!', 'You have joined the queue.', [
        { text: 'View my queue', onPress: () => router.replace('/(tabs)/queue') },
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

          <TouchableOpacity
            testID="service-book-btn"
            style={[styles.bookBtn, (status === 'closed' || booking) && { opacity: 0.5 }]}
            onPress={onBook}
            disabled={status === 'closed' || booking}
          >
            {booking ? <ActivityIndicator color="#fff" /> : (
              <Text style={styles.bookBtnText}>
                {status === 'closed' ? 'Service closed' : `Join queue  ·  Token #${(snap?.queue?.length ?? 0) + 1}`}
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
});
