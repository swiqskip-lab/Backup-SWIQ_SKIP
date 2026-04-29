import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { apiRequest, useAuth } from '../auth';
import { COLORS, RADIUS, SPACING } from '../theme';

export type Notif = {
  notification_id: string;
  type: string;
  title: string;
  message: string;
  data?: any;
  read: boolean;
  created_at: string;
};

type Ctx = {
  list: Notif[];
  unread: number;
  refresh: () => Promise<void>;
  markRead: (id: string) => Promise<void>;
  markAllRead: () => Promise<void>;
  remove: (id: string) => Promise<void>;
  lastUrgent: Notif | null;
  consumeUrgent: () => void;
};

// Notification types that should pop down through the prominent UrgencyBanner
// instead of showing as a small toast.
export const URGENT_NOTIF_TYPES = new Set<string>([
  'queue_started',
  'queue_paused',
  'queue_offline',
  'queue_now_serving',
  'queue_next',
  'provider_delayed',
  'provider_online',
  'broadcast',
]);

const NotifCtx = createContext<Ctx | null>(null);
export const useNotifications = () => {
  const v = useContext(NotifCtx);
  if (!v) throw new Error('useNotifications must be used within NotificationsProvider');
  return v;
};

const BACKEND = process.env.EXPO_PUBLIC_BACKEND_URL as string;

export function NotificationsProvider({ children }: { children: React.ReactNode }) {
  const { token, user } = useAuth();
  const [list, setList] = useState<Notif[]>([]);
  const [unread, setUnread] = useState(0);
  const [toastQueue, setToastQueue] = useState<Notif[]>([]);
  const [lastUrgent, setLastUrgent] = useState<Notif | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectRef = useRef<any>(null);

  const consumeUrgent = useCallback(() => setLastUrgent(null), []);

  const refresh = useCallback(async () => {
    if (!token) return;
    try {
      const r = await apiRequest('/notifications', { method: 'GET' }, token);
      setList(r.notifications || []);
      setUnread(r.unread_count || 0);
    } catch {}
  }, [token]);

  const markRead = useCallback(async (id: string) => {
    if (!token) return;
    try {
      await apiRequest(`/notifications/${id}/read`, { method: 'POST' }, token);
      setList((prev) => prev.map((n) => n.notification_id === id ? { ...n, read: true } : n));
      setUnread((u) => Math.max(0, u - 1));
    } catch {}
  }, [token]);

  const markAllRead = useCallback(async () => {
    if (!token) return;
    try {
      await apiRequest('/notifications/read-all', { method: 'POST' }, token);
      setList((prev) => prev.map((n) => ({ ...n, read: true })));
      setUnread(0);
    } catch {}
  }, [token]);

  const remove = useCallback(async (id: string) => {
    if (!token) return;
    try {
      await apiRequest(`/notifications/${id}`, { method: 'DELETE' }, token);
      setList((prev) => prev.filter((n) => n.notification_id !== id));
    } catch {}
  }, [token]);

  // Connect WS
  useEffect(() => {
    if (!token || !user) return;
    let closed = false;
    const connect = () => {
      try {
        const url = BACKEND.replace(/^http/, 'ws') + `/api/ws/notifications?token=${encodeURIComponent(token)}`;
        const ws = new WebSocket(url);
        wsRef.current = ws;
        ws.onopen = () => { refresh(); };
        ws.onmessage = (ev) => {
          try {
            const msg = JSON.parse(ev.data);
            if (msg.type === 'notification' && msg.data) {
              const n: Notif = msg.data;
              setList((prev) => [n, ...prev].slice(0, 100));
              setUnread((u) => u + 1);
              if (URGENT_NOTIF_TYPES.has(n.type)) {
                // Push down via the prominent UrgencyBanner instead of a small toast
                setLastUrgent(n);
              } else {
                setToastQueue((q) => [...q, n]);
              }
            } else if (msg.type === 'hello') {
              setUnread(msg.unread_count || 0);
            }
          } catch {}
        };
        ws.onclose = () => {
          if (closed) return;
          // Reconnect after 3s
          reconnectRef.current = setTimeout(connect, 3000);
        };
        ws.onerror = () => { try { ws.close(); } catch {} };
      } catch {}
    };
    connect();
    refresh();
    return () => {
      closed = true;
      if (reconnectRef.current) clearTimeout(reconnectRef.current);
      try { wsRef.current?.close(); } catch {}
    };
  }, [token, user, refresh]);

  return (
    <NotifCtx.Provider value={{ list, unread, refresh, markRead, markAllRead, remove, lastUrgent, consumeUrgent }}>
      {children}
      <ToastStack queue={toastQueue} onDone={(id) => setToastQueue((q) => q.filter((n) => n.notification_id !== id))} />
    </NotifCtx.Provider>
  );
}

// ============ Toast ============
function ToastStack({ queue, onDone }: { queue: Notif[]; onDone: (id: string) => void }) {
  return (
    <View pointerEvents="box-none" style={styles.toastLayer}>
      {queue.slice(-3).map((n, i) => (
        <ToastCard key={n.notification_id} notif={n} index={i} onDone={() => onDone(n.notification_id)} />
      ))}
    </View>
  );
}

function ToastCard({ notif, index, onDone }: { notif: Notif; index: number; onDone: () => void }) {
  const router = useRouter();
  const anim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.sequence([
      Animated.timing(anim, { toValue: 1, duration: 260, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      Animated.delay(3800),
      Animated.timing(anim, { toValue: 0, duration: 220, easing: Easing.in(Easing.cubic), useNativeDriver: true }),
    ]).start(() => onDone());
  }, []);
  const translateY = anim.interpolate({ inputRange: [0, 1], outputRange: [-80, 0] });
  const opacity = anim;
  const iconName: any =
    notif.type === 'booking_new' ? 'calendar' :
    notif.type === 'booking_confirmed' ? 'checkmark-circle' :
    notif.type === 'booking_cancelled_by_customer' || notif.type === 'booking_cancelled_by_staff' ? 'close-circle' :
    notif.type === 'booking_rescheduled' ? 'swap-horizontal' :
    notif.type === 'queue_now_serving' ? 'notifications' :
    notif.type === 'queue_next' ? 'hourglass' :
    notif.type === 'broadcast' ? 'megaphone' :
    'notifications-outline';
  const iconColor =
    notif.type.includes('cancelled') ? COLORS.statusDelayed :
    notif.type === 'queue_now_serving' ? COLORS.accent :
    COLORS.primary;
  return (
    <Animated.View style={[styles.toast, { transform: [{ translateY }], opacity, top: 40 + index * 8 }]}>
      <TouchableOpacity activeOpacity={0.85} onPress={() => { onDone(); router.push('/notifications'); }} style={styles.toastInner}>
        <View style={styles.toastIconWrap}><Ionicons name={iconName} size={18} color={iconColor} /></View>
        <View style={{ flex: 1 }}>
          <Text style={styles.toastTitle} numberOfLines={1}>{notif.title}</Text>
          <Text style={styles.toastBody} numberOfLines={2}>{notif.message}</Text>
        </View>
        <TouchableOpacity onPress={onDone} hitSlop={{ top: 8, left: 8, right: 8, bottom: 8 }}>
          <Ionicons name="close" size={16} color={COLORS.textMuted} />
        </TouchableOpacity>
      </TouchableOpacity>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  toastLayer: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 9999 },
  toast: {
    position: 'absolute', left: 12, right: 12, top: 40,
    backgroundColor: '#fff',
    borderRadius: RADIUS.card, padding: SPACING.sm,
    shadowColor: '#000', shadowOpacity: 0.18, shadowOffset: { width: 0, height: 6 }, shadowRadius: 14, elevation: 10,
    borderWidth: 1, borderColor: COLORS.border,
  },
  toastInner: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  toastIconWrap: { width: 34, height: 34, borderRadius: 17, backgroundColor: COLORS.surfaceMuted, alignItems: 'center', justifyContent: 'center' },
  toastTitle: { fontSize: 13, fontWeight: '700', color: COLORS.primary },
  toastBody: { fontSize: 11, color: COLORS.textMuted, marginTop: 2 },
});
