import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Animated,
  Easing,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useFocusEffect } from 'expo-router';
import { useAuth, apiRequest, BACKEND } from '../../auth';
import { COLORS, SPACING, RADIUS } from '../../theme';
import { Ionicons } from '@expo/vector-icons';

export default function MyQueue() {
  const { user, token } = useAuth();
  const router = useRouter();
  const [active, setActive] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const wsRef = useRef<WebSocket | null>(null);
  const pulse = useRef(new Animated.Value(1)).current;

  const loadActive = useCallback(async () => {
    try {
      const res = await apiRequest('/appointments/active', { method: 'GET' }, token);
      setActive(res.active);
    } catch (e) {
      // ignore
    } finally {
      setLoading(false);
    }
  }, [token]);

  useFocusEffect(
    useCallback(() => {
      loadActive();
    }, [loadActive]),
  );

  // WebSocket subscribe to active service
  useEffect(() => {
    if (!active?.service_id) {
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
      return;
    }
    const wsUrl = BACKEND.replace(/^http/, 'ws') + `/api/ws/queue/${active.service_id}`;
    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;
    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg.type === 'queue_update') {
          const snap = msg.data;
          // find my position
          const me = snap.queue.find((a: any) => a.user_id === user?.user_id);
          setActive((prev: any) => {
            if (!prev) return prev;
            if (!me) {
              // I'm no longer in queue - reload to get true state
              loadActive();
              return prev;
            }
            return {
              ...prev,
              position: me.position,
              status: me.status,
              eta_minutes: me.position * snap.avg_minutes_per_person,
              service_status: snap.status,
              now_serving: snap.now_serving,
            };
          });
        }
      } catch {}
    };
    ws.onerror = () => {};
    return () => {
      ws.close();
    };
  }, [active?.service_id, user?.user_id, loadActive]);

  // pulsing hero
  useEffect(() => {
    const anim = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1.06, duration: 1400, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 1, duration: 1400, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
      ]),
    );
    anim.start();
    return () => anim.stop();
  }, [pulse]);

  const onCancel = async () => {
    if (!active) return;
    Alert.alert('Leave queue?', 'You will lose your current position.', [
      { text: 'Stay', style: 'cancel' },
      {
        text: 'Leave',
        style: 'destructive',
        onPress: async () => {
          try {
            await apiRequest(`/appointments/${active.appointment_id}`, { method: 'DELETE' }, token);
            setActive(null);
          } catch (e: any) {
            Alert.alert('Error', e.message);
          }
        },
      },
    ]);
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.center}><ActivityIndicator size="large" color={COLORS.primary} /></View>
      </SafeAreaView>
    );
  }

  if (!active) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.empty}>
          <View style={styles.emptyIconBox}>
            <Ionicons name="pulse-outline" size={56} color={COLORS.accent} />
          </View>
          <Text style={styles.emptyTitle}>No active queue</Text>
          <Text style={styles.emptySub}>Book an appointment to see your live position here.</Text>
          <TouchableOpacity
            testID="queue-goto-discover"
            style={styles.primaryBtn}
            onPress={() => router.push('/(tabs)')}
          >
            <Text style={styles.primaryBtnText}>Browse services</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  const serviceStatus = active.service_status || 'running';
  const statusMap: any = {
    running: { bg: COLORS.statusRunningBg, fg: COLORS.statusRunning, label: 'Running' },
    paused: { bg: COLORS.statusPausedBg, fg: COLORS.statusPaused, label: 'Paused' },
    closed: { bg: COLORS.statusDelayedBg, fg: COLORS.statusDelayed, label: 'Closed' },
  };
  const sb = statusMap[serviceStatus] || statusMap.running;

  const isNow = active.position === 0;

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.container}>
        <Text style={styles.topLabel}>LIVE QUEUE</Text>
        <Text style={styles.serviceName} testID="queue-service-name">{active.service_name}</Text>
        <Text style={styles.providerName}>with {active.provider_name}</Text>

        <View style={[styles.statusPill, { backgroundColor: sb.bg, borderColor: sb.fg + '33' }]}>
          <View style={[styles.statusDot, { backgroundColor: sb.fg }]} />
          <Text style={[styles.statusText, { color: sb.fg }]} testID="queue-service-status">{sb.label}</Text>
        </View>

        <Animated.View style={[styles.hero, { transform: [{ scale: pulse }] }]}>
          {isNow ? (
            <>
              <Text style={styles.youArePrefix}>IT'S YOUR TURN</Text>
              <Text style={styles.nowText} testID="queue-now-serving">NOW</Text>
              <Text style={styles.nowSub}>Please head to the counter</Text>
            </>
          ) : (
            <>
              <Text style={styles.youArePrefix}>YOU ARE</Text>
              <Text style={styles.positionText} testID="queue-position-number">#{active.position}</Text>
              <Text style={styles.positionSub}>in line</Text>
            </>
          )}
        </Animated.View>

        <View style={styles.statRow}>
          <View style={styles.statCard} testID="queue-eta-card">
            <Text style={styles.statLabel}>EST. WAIT</Text>
            <Text style={styles.statValue}>
              {isNow ? 'Now' : active.eta_minutes === 0 ? '< 1 min' : `${active.eta_minutes} min`}
            </Text>
          </View>
          <View style={styles.statCard}>
            <Text style={styles.statLabel}>TOKEN #</Text>
            <Text style={styles.statValue}>{active.queue_number}</Text>
          </View>
        </View>

        {active.now_serving && !isNow ? (
          <View style={styles.nowServingCard}>
            <Text style={styles.nsLabel}>NOW SERVING</Text>
            <Text style={styles.nsValue}>Token #{active.now_serving.queue_number}</Text>
          </View>
        ) : null}

        <TouchableOpacity
          testID="queue-cancel-btn"
          style={styles.cancelBtn}
          onPress={onCancel}
        >
          <Ionicons name="exit-outline" size={18} color={COLORS.statusDelayed} />
          <Text style={styles.cancelText}>Leave queue</Text>
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.background },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  container: { padding: SPACING.lg, gap: SPACING.md, paddingBottom: SPACING.xl * 2 },
  topLabel: { fontSize: 11, letterSpacing: 2, color: COLORS.textMuted, fontWeight: '700' },
  serviceName: { fontSize: 28, fontWeight: '500', color: COLORS.primary, letterSpacing: -0.5 },
  providerName: { fontSize: 14, color: COLORS.textMuted, marginBottom: SPACING.sm },
  statusPill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: RADIUS.pill,
    borderWidth: 1,
  },
  statusDot: { width: 8, height: 8, borderRadius: 4 },
  statusText: { fontSize: 12, fontWeight: '600' },
  hero: {
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: SPACING.xl,
    alignItems: 'center',
    marginTop: SPACING.md,
  },
  youArePrefix: { fontSize: 12, letterSpacing: 2, color: COLORS.textMuted, fontWeight: '700' },
  positionText: { fontSize: 140, fontWeight: '800', color: COLORS.primary, letterSpacing: -6, lineHeight: 150 },
  positionSub: { fontSize: 14, color: COLORS.textMuted, marginTop: -8 },
  nowText: { fontSize: 80, fontWeight: '800', color: COLORS.statusRunning, letterSpacing: -3, marginTop: 4 },
  nowSub: { fontSize: 14, color: COLORS.statusRunning, marginTop: 4 },
  statRow: { flexDirection: 'row', gap: SPACING.md },
  statCard: {
    flex: 1,
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: SPACING.md,
    alignItems: 'center',
  },
  statLabel: { fontSize: 10, letterSpacing: 1.5, color: COLORS.textMuted, fontWeight: '700' },
  statValue: { fontSize: 22, fontWeight: '600', color: COLORS.primary, marginTop: 4 },
  nowServingCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: COLORS.surfaceMuted,
    borderRadius: RADIUS.input,
    padding: SPACING.md,
  },
  nsLabel: { fontSize: 11, letterSpacing: 1.5, color: COLORS.textMuted, fontWeight: '700' },
  nsValue: { fontSize: 16, fontWeight: '600', color: COLORS.accent },
  cancelBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    padding: SPACING.md,
    marginTop: SPACING.md,
  },
  cancelText: { color: COLORS.statusDelayed, fontSize: 14, fontWeight: '500' },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: SPACING.xl, gap: SPACING.md },
  emptyIconBox: {
    width: 96, height: 96, borderRadius: 48,
    backgroundColor: COLORS.surfaceMuted,
    alignItems: 'center', justifyContent: 'center',
  },
  emptyTitle: { fontSize: 22, fontWeight: '500', color: COLORS.primary, marginTop: SPACING.md },
  emptySub: { fontSize: 14, color: COLORS.textMuted, textAlign: 'center', maxWidth: 260 },
  primaryBtn: {
    backgroundColor: COLORS.primary,
    paddingHorizontal: SPACING.xl,
    paddingVertical: 14,
    borderRadius: RADIUS.pill,
    marginTop: SPACING.md,
  },
  primaryBtnText: { color: '#fff', fontWeight: '600', fontSize: 15 },
});
