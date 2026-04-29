import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Animated, Platform, Easing } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { apiRequest, BACKEND, useAuth } from '../auth';
import { COLORS, SPACING, RADIUS } from '../theme';
import { useNotifications, Notif } from './NotificationsProvider';

type AlertKind = 'reach10' | 'turn_now' | 'doctor_late' | null;

interface ActiveData {
  active: any | null;
}

interface QueueSnap {
  status: string;
  queue: { appointment_id: string; position: number; user_name: string }[];
  avg_minutes_per_person?: number;
}

const POLL_MS = 25_000;
const REACH_THRESHOLD_MIN = 10;
const DOCTOR_LATE_MIN = 5;
const DISMISS_KEY = 'urgency_dismiss_until';

/**
 * Global in-app urgency banner for customers.
 *
 * Triggers:
 *   • "It's your turn — head in NOW" when queue position == 0
 *   • "Reach in ~Nm" when queue ETA <= 10 min OR scheduled time is within 10 min
 *   • "Your doctor is running late" when scheduled time has passed by >5 min and
 *     status is still 'scheduled' OR service status is 'paused'/'closed'.
 *
 * Designed to coexist with the existing NotificationsProvider — it does not write
 * to the notifications collection, just renders a non-dismissable urgent banner
 * when the live queue/data justifies it.
 */
export default function UrgencyBanner() {
  return (
    <View pointerEvents="box-none">
      <PushUrgencyBanner />
      <EtaUrgencyBanner />
    </View>
  );
}

// =============================================================================
// 1)  PUSH-DRIVEN BANNER  — renders WS-pushed urgent notifications
//     (queue_started / queue_paused / queue_offline / queue_now_serving /
//      queue_next / provider_delayed / provider_online / broadcast)
// =============================================================================
const PUSH_AUTO_DISMISS_MS = 7000;

type PushPalette = { bg: string; fg: string; icon: keyof typeof Ionicons.glyphMap; tag: string };

const PUSH_PALETTE: Record<string, PushPalette> = {
  queue_started:      { bg: COLORS.statusRunning, fg: '#fff',    icon: 'play-circle',     tag: 'QUEUE LIVE' },
  queue_paused:       { bg: '#FFB020',            fg: '#1A1A1A', icon: 'pause-circle',    tag: 'QUEUE PAUSED' },
  queue_offline:      { bg: COLORS.statusDelayed, fg: '#fff',    icon: 'cloud-offline',   tag: 'PROVIDER OFFLINE' },
  queue_now_serving:  { bg: COLORS.statusRunning, fg: '#fff',    icon: 'walk',            tag: "IT'S YOUR TURN" },
  queue_next:         { bg: '#FFB020',            fg: '#1A1A1A', icon: 'hourglass',       tag: 'ALMOST YOUR TURN' },
  provider_delayed:   { bg: COLORS.statusDelayed, fg: '#fff',    icon: 'alert-circle',    tag: 'PROVIDER DELAYED' },
  provider_online:    { bg: COLORS.statusRunning, fg: '#fff',    icon: 'checkmark-circle',tag: 'PROVIDER ONLINE' },
  broadcast:          { bg: COLORS.primary || '#0F172A', fg: '#fff', icon: 'megaphone',   tag: 'ANNOUNCEMENT' },
};

function PushUrgencyBanner() {
  const router = useRouter();
  const { lastUrgent, consumeUrgent } = useNotifications();
  const slide = useRef(new Animated.Value(-160)).current;
  const opacity = useRef(new Animated.Value(0)).current;
  const dismissTimer = useRef<any>(null);
  const [shown, setShown] = useState<Notif | null>(null);

  const animateOut = useCallback(() => {
    Animated.parallel([
      Animated.timing(slide, { toValue: -160, duration: 220, easing: Easing.in(Easing.cubic), useNativeDriver: true }),
      Animated.timing(opacity, { toValue: 0, duration: 200, useNativeDriver: true }),
    ]).start(() => {
      setShown(null);
      consumeUrgent();
    });
  }, [slide, opacity, consumeUrgent]);

  // Whenever a new urgent notification arrives, animate down
  useEffect(() => {
    if (!lastUrgent) return;
    setShown(lastUrgent);
    slide.setValue(-160);
    opacity.setValue(0);
    Animated.parallel([
      Animated.spring(slide, { toValue: 0, friction: 8, tension: 70, useNativeDriver: true }),
      Animated.timing(opacity, { toValue: 1, duration: 240, useNativeDriver: true }),
    ]).start();
    if (dismissTimer.current) clearTimeout(dismissTimer.current);
    dismissTimer.current = setTimeout(animateOut, PUSH_AUTO_DISMISS_MS);
    return () => {
      if (dismissTimer.current) clearTimeout(dismissTimer.current);
    };
  }, [lastUrgent, slide, opacity, animateOut]);

  if (!shown) return null;
  const palette = PUSH_PALETTE[shown.type] || PUSH_PALETTE.broadcast;

  const onTap = () => {
    if (dismissTimer.current) clearTimeout(dismissTimer.current);
    animateOut();
    // Route based on type
    if (shown.type === 'broadcast') {
      router.push('/notifications');
    } else {
      router.push('/(tabs)/queue');
    }
  };

  return (
    <Animated.View
      style={[styles.wrap, { backgroundColor: palette.bg, transform: [{ translateY: slide }], opacity }]}
      pointerEvents="box-none"
    >
      <TouchableOpacity
        testID={`push-urgency-${shown.type}`}
        onPress={onTap}
        activeOpacity={0.85}
        style={styles.tap}
      >
        <View style={styles.iconBox}>
          <Ionicons name={palette.icon} size={22} color={palette.fg} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[styles.tag, { color: palette.fg, opacity: 0.85 }]}>{palette.tag}</Text>
          <Text style={[styles.title, { color: palette.fg }]} numberOfLines={1}>{shown.title}</Text>
          <Text style={[styles.sub, { color: palette.fg, opacity: 0.92 }]} numberOfLines={2}>{shown.message}</Text>
        </View>
        <TouchableOpacity
          onPress={() => { if (dismissTimer.current) clearTimeout(dismissTimer.current); animateOut(); }}
          style={styles.closeBtn}
          testID="push-urgency-close"
          hitSlop={{ top: 8, left: 8, right: 8, bottom: 8 }}
        >
          <Ionicons name="close" size={18} color={palette.fg} />
        </TouchableOpacity>
      </TouchableOpacity>
    </Animated.View>
  );
}

// =============================================================================
// 2)  ETA-DRIVEN BANNER  — existing logic (turn_now / reach10 / doctor_late)
// =============================================================================
function EtaUrgencyBanner() {
  const { user, token } = useAuth();
  const router = useRouter();
  const [active, setActive] = useState<any | null>(null);
  const [snap, setSnap] = useState<QueueSnap | null>(null);
  const [now, setNow] = useState<number>(Date.now());
  const [dismissedUntil, setDismissedUntil] = useState<number>(0);
  const wsRef = useRef<WebSocket | null>(null);

  // Tick every 30s so countdowns stay fresh
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);

  // Poll /appointments/active for the current customer (only if they're a customer)
  const refreshActive = useCallback(async () => {
    if (!token || !user || user.role !== 'customer') { setActive(null); return; }
    try {
      const data: ActiveData = await apiRequest('/appointments/active', { method: 'GET' }, token);
      setActive(data?.active || null);
    } catch { /* silent */ }
  }, [token, user]);

  useEffect(() => { refreshActive(); }, [refreshActive]);
  useEffect(() => {
    const t = setInterval(refreshActive, POLL_MS);
    return () => clearInterval(t);
  }, [refreshActive]);

  // Subscribe to live queue WS for the active service so position updates instantly
  useEffect(() => {
    if (!active?.service_id) { setSnap(null); return; }
    try {
      const wsBase = BACKEND.replace(/^http/, 'ws');
      const ws = new WebSocket(`${wsBase}/api/ws/queue/${active.service_id}`);
      wsRef.current = ws;
      ws.onmessage = (ev) => {
        try { setSnap(JSON.parse(ev.data)); } catch { /* ignore */ }
      };
      return () => { try { ws.close(); } catch {} };
    } catch { /* ignore */ }
  }, [active?.service_id]);

  // Compute alert kind ----------------------------------------------------
  let kind: AlertKind = null;
  let etaMin = 0;
  let svcName = active?.service_name || '';

  if (active && now > dismissedUntil) {
    const isLive = active.status === 'waiting' || active.status === 'serving';
    let pos = active.position ?? 999;
    let avg = (snap?.avg_minutes_per_person || active.avg_minutes_per_person || 15);
    if (snap?.queue) {
      const me = snap.queue.find((q) => q.appointment_id === active.appointment_id);
      if (me) pos = me.position;
    }
    etaMin = Math.max(0, pos * avg);

    if (isLive && pos === 0) {
      kind = 'turn_now';
    } else if (isLive && etaMin > 0 && etaMin <= REACH_THRESHOLD_MIN) {
      kind = 'reach10';
    } else if (active.status === 'scheduled' && active.scheduled_date && active.scheduled_time) {
      const dt = new Date(`${active.scheduled_date}T${active.scheduled_time}:00`).getTime();
      const diffMin = Math.round((dt - now) / 60_000);
      if (diffMin <= -DOCTOR_LATE_MIN && diffMin > -180) {
        // scheduled time passed 5+ min ago, < 3 hrs ago → doctor running late
        kind = 'doctor_late';
        etaMin = Math.abs(diffMin);
      } else if (diffMin >= 0 && diffMin <= REACH_THRESHOLD_MIN) {
        kind = 'reach10';
        etaMin = diffMin;
      }
    }

    // Doctor-late ALSO triggers if service.status is paused / closed while you're in queue
    if (!kind && (snap?.status === 'paused' || snap?.status === 'closed')) {
      kind = 'doctor_late';
      etaMin = 0;
    }
  }

  // Pulse animation for high-priority alerts
  const pulse = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (!kind) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1.04, duration: 700, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 1, duration: 700, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [kind, pulse]);

  if (!kind || !user || user.role !== 'customer') return null;

  // Style per alert kind
  const palette = kind === 'turn_now'
    ? { bg: COLORS.statusRunning, fg: '#fff', icon: 'walk', tag: "IT'S YOUR TURN", title: 'Head in now', sub: `${svcName} is ready for you.` }
    : kind === 'reach10'
      ? { bg: '#FFB020', fg: '#1A1A1A', icon: 'time', tag: 'REACH IN ~' + etaMin + ' MIN', title: `${svcName}`, sub: `Get there in ${etaMin} minute${etaMin === 1 ? '' : 's'} so you don\u2019t miss your turn.` }
      : { bg: COLORS.statusDelayed, fg: '#fff', icon: 'alert-circle', tag: 'DOCTOR RUNNING LATE', title: svcName || 'Your appointment', sub: etaMin > 0
            ? `Your slot was ${etaMin} min ago. We'll notify you when it resumes.`
            : 'Your provider is paused. We\u2019ll alert you the moment it resumes.' };

  const dismiss = () => {
    // hide for 10 minutes
    setDismissedUntil(Date.now() + 10 * 60_000);
  };

  return (
    <Animated.View style={[styles.wrap, { backgroundColor: palette.bg, transform: [{ scale: pulse }] }]} pointerEvents="box-none">
      <TouchableOpacity
        testID={`urgency-banner-${kind}`}
        onPress={() => router.push('/(tabs)/queue')}
        activeOpacity={0.85}
        style={styles.tap}
      >
        <View style={styles.iconBox}>
          <Ionicons name={palette.icon as any} size={22} color={palette.fg} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[styles.tag, { color: palette.fg, opacity: 0.85 }]}>{palette.tag}</Text>
          <Text style={[styles.title, { color: palette.fg }]} numberOfLines={1}>{palette.title}</Text>
          <Text style={[styles.sub, { color: palette.fg, opacity: 0.92 }]} numberOfLines={2}>{palette.sub}</Text>
        </View>
        <TouchableOpacity onPress={dismiss} style={styles.closeBtn} testID="urgency-banner-close">
          <Ionicons name="close" size={18} color={palette.fg} />
        </TouchableOpacity>
      </TouchableOpacity>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    marginHorizontal: SPACING.md,
    marginTop: Platform.OS === 'ios' ? 6 : 8,
    borderRadius: RADIUS.card,
    overflow: 'hidden',
    shadowColor: '#000', shadowOpacity: 0.18, shadowRadius: 10, shadowOffset: { width: 0, height: 4 },
    elevation: 6,
    zIndex: 999,
  },
  tap: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12 },
  iconBox: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.18)' },
  tag: { fontSize: 9, fontWeight: '900', letterSpacing: 1.6 },
  title: { fontSize: 15, fontWeight: '800', marginTop: 1 },
  sub: { fontSize: 11, fontWeight: '600', marginTop: 2 },
  closeBtn: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.18)' },
});
