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
  Modal,
  TextInput,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useFocusEffect } from 'expo-router';
import { useAuth, apiRequest, BACKEND } from '../../auth';
import { COLORS, SPACING, RADIUS } from '../../theme';
import { Ionicons } from '@expo/vector-icons';
import { to12h, prettyDate } from '../../utils/time';

interface Appt {
  appointment_id: string;
  service_id: string;
  user_id: string;
  status: string;
  position: number;
  queue_number: number;
  scheduled_date?: string | null;
  scheduled_time?: string | null;
  cancellation_reason?: string;
  rescheduled_from?: string | null;
  booked_at: string;
}

interface LiveState {
  [service_id: string]: any; // snapshot per service
}

export default function MyQueue() {
  const { user, token } = useAuth();
  const router = useRouter();
  const [appts, setAppts] = useState<Appt[]>([]);
  const [services, setServices] = useState<Record<string, any>>({});
  const [live, setLive] = useState<LiveState>({});
  const [loading, setLoading] = useState(true);
  const pulse = useRef(new Animated.Value(1)).current;
  const blink = useRef(new Animated.Value(1)).current;
  const wsRefs = useRef<Record<string, WebSocket>>({});
  const [cancelFor, setCancelFor] = useState<Appt | null>(null);
  const [cancelReason, setCancelReason] = useState('');

  // Continuous blink loop for the LIVE STATUS green dot
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(blink, { toValue: 0.25, duration: 600, useNativeDriver: true }),
        Animated.timing(blink, { toValue: 1, duration: 600, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [blink]);

  const load = useCallback(async () => {
    try {
      const [mine, all] = await Promise.all([
        apiRequest('/appointments/mine', { method: 'GET' }, token),
        apiRequest('/services', { method: 'GET' }, token),
      ]);
      // Active = waiting / serving / scheduled
      const active = mine.filter((a: Appt) => ['waiting', 'serving', 'scheduled'].includes(a.status));
      // Sort: LIVE (waiting/serving) first, then scheduled by soonest upcoming date/time ASC
      const isLiveStatus = (s: string) => s === 'waiting' || s === 'serving';
      const isAppointmentExpiredStatic = (a: Appt) => {
        if (a.status !== 'scheduled' || !a.scheduled_date || !a.scheduled_time) return false;
        try {
          const dt = new Date(`${a.scheduled_date}T${a.scheduled_time}:00`);
          return dt.getTime() + 30 * 60_000 < Date.now();
        } catch { return false; }
      };
      active.sort((a: Appt, b: Appt) => {
        const aLive = isLiveStatus(a.status);
        const bLive = isLiveStatus(b.status);
        if (aLive !== bLive) return aLive ? -1 : 1;
        // Expired (scheduled in past) sinks below upcoming scheduled
        const aExpired = isAppointmentExpiredStatic(a);
        const bExpired = isAppointmentExpiredStatic(b);
        if (aExpired !== bExpired) return aExpired ? 1 : -1;
        // Both same bucket → compare by scheduled_date + scheduled_time (empty/null sinks to bottom)
        const aKey = `${a.scheduled_date || '9999-99-99'} ${a.scheduled_time || '99:99'}`;
        const bKey = `${b.scheduled_date || '9999-99-99'} ${b.scheduled_time || '99:99'}`;
        if (aKey !== bKey) return aKey < bKey ? -1 : 1;
        // Tiebreak on token number
        return (a.queue_number || 0) - (b.queue_number || 0);
      });
      setAppts(active);
      const svcMap: Record<string, any> = {};
      for (const s of all) svcMap[s.service_id] = s;
      setServices(svcMap);
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, [token]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  // Auto-refresh while screen is focused — re-fetch /appointments/active every
  // 5s so token numbers, status changes, reschedules etc. surface in near
  // real-time without manual pull-to-refresh. WebSocket already drives the
  // queue snapshot; this poll covers the appointments list itself.
  useFocusEffect(useCallback(() => {
    const id = setInterval(() => { load(); }, 5000);
    return () => clearInterval(id);
  }, [load]));

  // Open one WS per unique live service (not scheduled-only)
  useEffect(() => {
    const liveSvcIds = Array.from(new Set(
      appts.filter((a) => a.status === 'waiting' || a.status === 'serving').map((a) => a.service_id),
    ));
    // Close stale
    Object.keys(wsRefs.current).forEach((sid) => {
      if (!liveSvcIds.includes(sid)) {
        wsRefs.current[sid]?.close();
        delete wsRefs.current[sid];
      }
    });
    liveSvcIds.forEach((sid) => {
      if (wsRefs.current[sid]) return;
      const ws = new WebSocket(BACKEND.replace(/^http/, 'ws') + `/api/ws/queue/${sid}`);
      wsRefs.current[sid] = ws;
      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          if (msg.type === 'queue_update') {
            setLive((prev) => ({ ...prev, [sid]: msg.data }));
          }
        } catch {}
      };
    });
    return () => { /* cleanup on unmount */ };
  }, [appts]);

  useEffect(() => {
    return () => {
      Object.values(wsRefs.current).forEach((ws) => ws.close());
      wsRefs.current = {};
    };
  }, []);

  useEffect(() => {
    const anim = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1.05, duration: 1400, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 1, duration: 1400, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
      ]),
    );
    anim.start();
    return () => anim.stop();
  }, [pulse]);

  const doCancel = async () => {
    if (!cancelFor) return;
    try {
      await apiRequest(`/appointments/${cancelFor.appointment_id}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ reason: cancelReason.trim() || 'No reason' }),
      }, token);
      setCancelFor(null);
      setCancelReason('');
      load();
    } catch (e: any) {
      Alert.alert('Error', e.message);
    }
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.center}><ActivityIndicator size="large" color={COLORS.primary} /></View>
      </SafeAreaView>
    );
  }

  if (appts.length === 0) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.empty}>
          <View style={styles.emptyIconBox}><Ionicons name="pulse-outline" size={56} color={COLORS.accent} /></View>
          <Text style={styles.emptyTitle}>No active appointments</Text>
          <Text style={styles.emptySub}>Book a service to track your position here.</Text>
          <TouchableOpacity testID="queue-goto-discover" style={styles.primaryBtn} onPress={() => router.push('/(tabs)')}>
            <Text style={styles.primaryBtnText}>Browse services</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  const statusMap: any = {
    waiting: { bg: COLORS.statusRunningBg, fg: COLORS.statusRunning, label: 'Live queue' },
    serving: { bg: COLORS.statusRunningBg, fg: COLORS.statusRunning, label: 'Being served' },
    scheduled: { bg: COLORS.statusPausedBg, fg: COLORS.statusPaused, label: 'Scheduled' },
  };

  // Expired = scheduled slot time (+ avg duration buffer) is in the past
  const isAppointmentExpired = (a: Appt, svc: any) => {
    if (a.status !== 'scheduled' || !a.scheduled_date || !a.scheduled_time) return false;
    try {
      const dt = new Date(`${a.scheduled_date}T${a.scheduled_time}:00`);
      const buffer = (svc?.avg_minutes_per_person || 15) * 60_000;
      return dt.getTime() + buffer < Date.now();
    } catch {
      return false;
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.container}>
        <Text style={styles.topLabel}>MY APPOINTMENTS</Text>
        <Text style={styles.heroTitle}>{appts.length} active</Text>

        {appts.map((a) => {
          const svc = services[a.service_id] || {};
          const snap = live[a.service_id];
          const isLive = a.status === 'waiting' || a.status === 'serving';
          const expired = isAppointmentExpired(a, svc);
          // Derive live position from WS snapshot if available
          let pos = a.position;
          let eta = 0;
          if (snap) {
            const me = snap.queue.find((q: any) => q.appointment_id === a.appointment_id);
            if (me) {
              pos = me.position;
              eta = pos * (snap.avg_minutes_per_person || svc.avg_minutes_per_person || 15);
            }
          }
          const st = expired
            ? { bg: COLORS.surfaceMuted, fg: COLORS.statusDelayed, label: 'Closed' }
            : (statusMap[a.status] || statusMap.waiting);
          const isNow = isLive && pos === 0;

          return (
            <View
              key={a.appointment_id}
              style={[styles.apptCard, expired && styles.apptCardExpired]}
              testID={`myq-appt-${a.appointment_id}`}
            >
              <TouchableOpacity
                testID={`myq-appt-card-${a.appointment_id}`}
                activeOpacity={0.7}
                onPress={() => router.push(`/service/${a.service_id}`)}
              >
                <View style={styles.apptHeader}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.svcName}>{svc.name || 'Service'}</Text>
                    <Text style={styles.svcProvider}>{svc.provider_name || ''}</Text>
                  </View>
                  <View style={[styles.statusPill, { backgroundColor: st.bg, borderColor: st.fg + '33' }]}>
                    <View style={[styles.statusDot, { backgroundColor: st.fg }]} />
                    <Text style={[styles.statusText, { color: st.fg }]}>{st.label}</Text>
                  </View>
                  <Ionicons name="chevron-forward" size={16} color={COLORS.textMuted} style={{ marginLeft: 4 }} />
                </View>

                {isLive ? (
                  <Animated.View style={[styles.hero, { transform: [{ scale: pulse }] }]}>
                    {isNow ? (
                      <>
                        <Text style={styles.youArePrefix}>IT&apos;S YOUR TURN</Text>
                        <Text style={styles.nowText}>NOW</Text>
                      </>
                    ) : (
                      <>
                        <Text style={styles.youArePrefix}>YOU ARE</Text>
                        <Text style={styles.positionText}>#{pos}</Text>
                        <Text style={styles.positionSub}>~{eta} min waiting time</Text>
                        {eta > 0 ? (
                          <View style={styles.etaClockBadge}>
                            <Ionicons name="time" size={12} color={COLORS.primary} />
                            <Text style={styles.etaClockText}>
                              Estimated turn at {(() => {
                                const t = new Date(Date.now() + eta * 60_000);
                                return t.toLocaleTimeString('en', { hour: 'numeric', minute: '2-digit', hour12: true });
                              })()}
                            </Text>
                          </View>
                        ) : null}
                      </>
                    )}
                  </Animated.View>
                ) : (
                  <View style={styles.scheduledBox}>
                    <Ionicons name="calendar-outline" size={24} color={COLORS.primary} />
                    <View style={{ flex: 1, marginLeft: SPACING.sm }}>
                      <Text style={styles.schedDate}>{prettyDate(a.scheduled_date)}</Text>
                      <Text style={styles.schedTime}>{to12h(a.scheduled_time)}</Text>
                      {(() => {
                        try {
                          const dt = new Date(`${a.scheduled_date}T${a.scheduled_time}:00`);
                          const diffMs = dt.getTime() - Date.now();
                          if (expired) return <Text style={styles.schedCountdown}>Slot has passed</Text>;
                          if (diffMs <= 0) return <Text style={[styles.schedCountdown, { color: COLORS.statusRunning }]}>Starting now</Text>;
                          const mins = Math.round(diffMs / 60_000);
                          if (mins < 60) return <Text style={[styles.schedCountdown, mins <= 15 && { color: COLORS.statusPaused }]}>Starts in {mins} min</Text>;
                          const hrs = Math.floor(mins / 60);
                          const rem = mins % 60;
                          if (hrs < 24) return <Text style={styles.schedCountdown}>Starts in {hrs}h{rem > 0 ? ` ${rem}m` : ''}</Text>;
                          const days = Math.floor(hrs / 24);
                          return <Text style={styles.schedCountdown}>In {days} day{days === 1 ? '' : 's'}</Text>;
                        } catch { return null; }
                      })()}
                    </View>
                    <View style={{ alignItems: 'flex-end' }}>
                      <Text style={styles.tokenLabelMini}>TOKEN</Text>
                      <Text style={styles.tokenText}>#{a.queue_number}</Text>
                    </View>
                  </View>
                )}

                {/* Universal 3-metric tile row · IN QUEUE · WAITING TIME · AVG */}
                <View style={styles.liveStatusHeader}>
                  <Animated.View style={[styles.liveDot, expired && styles.liveDotExpired, { opacity: expired ? 0.4 : blink }]} />
                  <Text style={[styles.liveStatusTitle, expired && styles.liveStatusTitleExpired]}>
                    {expired ? 'INACTIVE' : 'LIVE STATUS'}
                  </Text>
                </View>
                <View style={styles.metricsRow}>
                  <View style={styles.metricTile}>
                    <Text style={styles.metricLabel}>IN QUEUE</Text>
                    <Text style={styles.metricValue}>
                      {isLive ? (isNow ? 'NOW' : `#${pos}`) : `#${a.queue_number}`}
                    </Text>
                  </View>
                  <View style={styles.metricTile}>
                    <Text style={styles.metricLabel}>WAITING TIME</Text>
                    <Text style={styles.metricValue}>
                      {isLive ? (isNow ? '0 min' : `~${eta}m`) : '—'}
                    </Text>
                  </View>
                  <View style={styles.metricTile}>
                    <Text style={styles.metricLabel}>AVG</Text>
                    <Text style={styles.metricValue}>
                      {(snap?.avg_minutes_per_person || svc.avg_minutes_per_person || 15)}m
                    </Text>
                  </View>
                </View>

                {a.rescheduled_from ? (
                  <Text style={styles.rescheduledNote}>
                    Rescheduled from {a.rescheduled_from}
                  </Text>
                ) : null}
              </TouchableOpacity>

              {expired ? (
                <View style={styles.expiredBanner}>
                  <Ionicons name="lock-closed" size={14} color={COLORS.statusDelayed} />
                  <Text style={styles.expiredBannerText}>
                    This appointment date has passed. Please book a new slot.
                  </Text>
                </View>
              ) : (
                <View style={styles.actionRow}>
                  <TouchableOpacity
                    testID={`myq-reschedule-${a.appointment_id}`}
                    style={styles.rescheduleBtn}
                    onPress={() => router.push(`/service/${a.service_id}?reschedule_appt=${a.appointment_id}`)}
                  >
                    <Ionicons name="calendar-outline" size={14} color="#fff" />
                    <Text style={styles.rescheduleText}>Reschedule</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    testID={`myq-cancel-${a.appointment_id}`}
                    style={styles.cancelBtnOutline}
                    onPress={() => { setCancelFor(a); setCancelReason(''); }}
                  >
                    <Ionicons name="close-outline" size={14} color={COLORS.statusDelayed} />
                    <Text style={styles.cancelBtnOutlineText}>Cancel</Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>
          );
        })}
      </ScrollView>

      <Modal visible={!!cancelFor} animationType="slide" transparent onRequestClose={() => setCancelFor(null)}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.modalRoot}>
          <TouchableOpacity style={styles.modalBackdrop} activeOpacity={1} onPress={() => setCancelFor(null)} />
          <View style={styles.modalCard}>
            <View style={styles.modalHandle} />
            <Text style={styles.modalTitle}>Cancel appointment?</Text>
            <Text style={styles.modalSub}>Please tell the provider why you&apos;re cancelling.</Text>
            <TextInput
              testID="myq-cancel-reason-input"
              autoFocus
              value={cancelReason}
              onChangeText={setCancelReason}
              placeholder="e.g. I&apos;m no longer able to make it"
              placeholderTextColor={COLORS.textMuted}
              style={[styles.modalInput, { minHeight: 80 }]}
              multiline
            />
            <View style={styles.modalActions}>
              <TouchableOpacity style={styles.modalCancel} onPress={() => setCancelFor(null)}>
                <Text style={styles.modalCancelText}>Keep it</Text>
              </TouchableOpacity>
              <TouchableOpacity
                testID="myq-cancel-confirm"
                style={styles.modalConfirm}
                onPress={doCancel}
              >
                <Text style={styles.modalConfirmText}>Confirm cancel</Text>
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.background },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  container: { padding: SPACING.lg, gap: SPACING.md, paddingBottom: SPACING.xl * 2 },
  topLabel: { fontSize: 11, letterSpacing: 2, color: COLORS.textMuted, fontWeight: '700' },
  heroTitle: { fontSize: 32, fontWeight: '300', color: COLORS.primary, letterSpacing: -1, marginBottom: SPACING.sm },
  apptCard: {
    backgroundColor: COLORS.surface, borderRadius: RADIUS.card,
    borderWidth: 1, borderColor: COLORS.border, padding: SPACING.md, gap: SPACING.sm,
  },
  apptCardExpired: {
    backgroundColor: COLORS.surfaceMuted,
    borderColor: COLORS.statusDelayed + '33',
    opacity: 0.85,
  },
  liveDotExpired: { backgroundColor: COLORS.textMuted },
  liveStatusTitleExpired: { color: COLORS.statusDelayed },
  expiredBanner: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    paddingVertical: 10, paddingHorizontal: SPACING.md,
    backgroundColor: COLORS.statusDelayedBg, borderRadius: RADIUS.input,
    borderWidth: 1, borderColor: COLORS.statusDelayed + '33',
  },
  expiredBannerText: {
    flex: 1, fontSize: 12, fontWeight: '600', color: COLORS.statusDelayed,
  },
  apptHeader: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  svcName: { fontSize: 18, fontWeight: '600', color: COLORS.textMain },
  svcProvider: { fontSize: 12, color: COLORS.textMuted, marginTop: 2 },
  statusPill: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    paddingHorizontal: 10, paddingVertical: 4,
    borderRadius: RADIUS.pill, borderWidth: 1,
  },
  statusDot: { width: 6, height: 6, borderRadius: 3 },
  statusText: { fontSize: 11, fontWeight: '600' },
  hero: { alignItems: 'center', paddingVertical: SPACING.md, backgroundColor: COLORS.surfaceMuted, borderRadius: RADIUS.input },
  youArePrefix: { fontSize: 10, letterSpacing: 2, color: COLORS.textMuted, fontWeight: '700' },
  positionText: { fontSize: 72, fontWeight: '800', color: COLORS.primary, letterSpacing: -3, lineHeight: 76 },
  positionSub: { fontSize: 13, color: COLORS.textMuted, marginTop: 2 },
  etaClockBadge: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    backgroundColor: COLORS.primary + '14',
    borderWidth: 1, borderColor: COLORS.primary + '33',
    borderRadius: RADIUS.pill,
    paddingHorizontal: 10, paddingVertical: 4,
    marginTop: 8,
  },
  etaClockText: { fontSize: 11, color: COLORS.primary, fontWeight: '700', letterSpacing: 0.4 },
  nowText: { fontSize: 48, fontWeight: '800', color: COLORS.statusRunning, letterSpacing: -2 },
  scheduledBox: { flexDirection: 'row', alignItems: 'center', backgroundColor: COLORS.surfaceMuted, padding: SPACING.md, borderRadius: RADIUS.input },
  liveStatusHeader: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    marginTop: SPACING.md, marginBottom: 2,
  },
  liveDot: {
    width: 9, height: 9, borderRadius: 5,
    backgroundColor: COLORS.statusRunning,
    shadowColor: COLORS.statusRunning, shadowOpacity: 0.6, shadowRadius: 4,
  },
  liveStatusTitle: {
    fontSize: 12, fontWeight: '900', letterSpacing: 1.8,
    color: COLORS.statusRunning,
  },
  metricsRow: {
    flexDirection: 'row', gap: SPACING.sm, marginTop: 4,
  },
  metricTile: {
    flex: 1, alignItems: 'center', justifyContent: 'center',
    paddingVertical: 10, paddingHorizontal: 6,
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.input,
    borderWidth: 1, borderColor: COLORS.border, gap: 2,
  },
  metricLabel: { fontSize: 9, letterSpacing: 1.3, color: COLORS.textMuted, fontWeight: '700' },
  metricValue: { fontSize: 16, fontWeight: '800', color: COLORS.primary, letterSpacing: -0.3 },
  schedDate: { fontSize: 16, fontWeight: '600', color: COLORS.primary },
  schedTime: { fontSize: 13, color: COLORS.textMuted, marginTop: 2 },
  schedCountdown: { fontSize: 11, color: COLORS.primary, fontWeight: '700', marginTop: 4, letterSpacing: 0.4 },
  tokenLabelMini: { fontSize: 9, color: COLORS.textMuted, fontWeight: '700', letterSpacing: 1 },
  tokenText: { fontSize: 18, fontWeight: '700', color: COLORS.accent },
  rescheduledNote: { fontSize: 11, color: COLORS.statusPaused, fontStyle: 'italic', textAlign: 'center' },
  tapHintRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4,
    marginTop: SPACING.sm, paddingTop: SPACING.sm,
    borderTopWidth: 1, borderTopColor: COLORS.border,
  },
  tapHint: { fontSize: 10, color: COLORS.textMuted, fontStyle: 'italic' },
  actionRow: { flexDirection: 'row', gap: 8, marginTop: SPACING.sm },
  rescheduleBtn: {
    flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    paddingVertical: 11, borderRadius: RADIUS.pill, backgroundColor: COLORS.primary,
  },
  rescheduleText: { color: '#fff', fontSize: 13, fontWeight: '700', letterSpacing: 0.3 },
  cancelBtnOutline: {
    flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    paddingVertical: 11, borderRadius: RADIUS.pill,
    backgroundColor: COLORS.surface, borderWidth: 1.5, borderColor: COLORS.statusDelayed,
  },
  cancelBtnOutlineText: { color: COLORS.statusDelayed, fontSize: 13, fontWeight: '700', letterSpacing: 0.3 },
  cancelRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    paddingVertical: 10, marginTop: 4,
  },
  cancelText: { color: COLORS.statusDelayed, fontSize: 13, fontWeight: '500' },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: SPACING.xl, gap: SPACING.md },
  emptyIconBox: { width: 96, height: 96, borderRadius: 48, backgroundColor: COLORS.surfaceMuted, alignItems: 'center', justifyContent: 'center' },
  emptyTitle: { fontSize: 22, fontWeight: '500', color: COLORS.primary, marginTop: SPACING.md },
  emptySub: { fontSize: 14, color: COLORS.textMuted, textAlign: 'center', maxWidth: 260 },
  primaryBtn: { backgroundColor: COLORS.primary, paddingHorizontal: SPACING.xl, paddingVertical: 14, borderRadius: RADIUS.pill, marginTop: SPACING.md },
  primaryBtnText: { color: '#fff', fontWeight: '600', fontSize: 15 },
  modalRoot: { flex: 1, justifyContent: 'flex-end' },
  modalBackdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.4)' },
  modalCard: {
    backgroundColor: COLORS.surface, borderTopLeftRadius: 28, borderTopRightRadius: 28,
    padding: SPACING.lg, paddingBottom: SPACING.xl, gap: SPACING.sm,
  },
  modalHandle: { width: 40, height: 4, borderRadius: 2, backgroundColor: COLORS.border, alignSelf: 'center', marginBottom: SPACING.sm },
  modalTitle: { fontSize: 20, fontWeight: '600', color: COLORS.primary },
  modalSub: { fontSize: 13, color: COLORS.textMuted, marginBottom: SPACING.sm },
  modalInput: {
    borderWidth: 1, borderColor: COLORS.border, borderRadius: RADIUS.input,
    padding: SPACING.md, fontSize: 15, color: COLORS.textMain, backgroundColor: COLORS.surface,
    textAlignVertical: 'top',
  },
  modalActions: { flexDirection: 'row', gap: SPACING.sm, marginTop: SPACING.md },
  modalCancel: { flex: 1, paddingVertical: 14, alignItems: 'center', borderRadius: RADIUS.pill, backgroundColor: COLORS.surfaceMuted },
  modalCancelText: { color: COLORS.textMain, fontWeight: '500' },
  modalConfirm: { flex: 2, paddingVertical: 14, alignItems: 'center', borderRadius: RADIUS.pill, backgroundColor: COLORS.statusDelayed },
  modalConfirmText: { color: '#fff', fontWeight: '600' },
});
