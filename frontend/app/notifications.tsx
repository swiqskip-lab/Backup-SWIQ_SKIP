import React, { useCallback } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ScrollView, RefreshControl } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter, useFocusEffect } from 'expo-router';
import { useNotifications, Notif } from '../components/NotificationsProvider';
import { COLORS, SPACING, RADIUS } from '../theme';

const TYPE_ICON: Record<string, any> = {
  booking_new: 'calendar',
  booking_confirmed: 'checkmark-circle',
  booking_cancelled_by_customer: 'close-circle',
  booking_cancelled_by_staff: 'close-circle',
  booking_rescheduled: 'swap-horizontal',
  queue_now_serving: 'notifications',
  queue_next: 'hourglass',
  broadcast: 'megaphone',
};

export default function NotificationsScreen() {
  const { list, unread, refresh, markRead, markAllRead, remove } = useNotifications();
  const router = useRouter();
  const [refreshing, setRefreshing] = React.useState(false);

  useFocusEffect(useCallback(() => { refresh(); }, [refresh]));

  const onRefresh = async () => { setRefreshing(true); await refresh(); setRefreshing(false); };

  const relTime = (iso: string) => {
    try {
      const d = new Date(iso);
      const diff = (Date.now() - d.getTime()) / 1000;
      if (diff < 60) return 'just now';
      if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
      if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
      if (diff < 86400 * 7) return `${Math.floor(diff / 86400)}d ago`;
      return d.toLocaleDateString();
    } catch { return ''; }
  };

  const tapItem = (n: Notif) => {
    if (!n.read) markRead(n.notification_id);
    const sid = n.data?.service_id;
    if (n.type === 'booking_new' || n.type === 'booking_cancelled_by_customer' || n.type === 'booking_rescheduled') {
      router.push('/staff');
    } else if (sid) {
      router.push(`/service/${sid}`);
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} testID="notif-back"><Ionicons name="arrow-back" size={22} color={COLORS.primary} /></TouchableOpacity>
        <Text style={styles.title}>Notifications {unread > 0 ? `(${unread})` : ''}</Text>
        {list.length > 0 ? (
          <TouchableOpacity onPress={markAllRead} testID="notif-mark-all">
            <Text style={styles.linkText}>Mark all read</Text>
          </TouchableOpacity>
        ) : <View style={{ width: 22 }} />}
      </View>
      <ScrollView
        contentContainerStyle={styles.container}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={COLORS.primary} />}
      >
        {list.length === 0 ? (
          <View style={styles.empty}>
            <Ionicons name="notifications-off-outline" size={48} color={COLORS.textMuted} />
            <Text style={styles.emptyText}>No notifications yet</Text>
            <Text style={styles.emptyHint}>Booking confirmations, queue updates and announcements will appear here.</Text>
          </View>
        ) : list.map((n) => (
          <TouchableOpacity
            key={n.notification_id}
            testID={`notif-item-${n.notification_id}`}
            style={[styles.item, !n.read && styles.itemUnread]}
            onPress={() => tapItem(n)}
          >
            <View style={styles.iconWrap}>
              <Ionicons name={TYPE_ICON[n.type] || 'notifications-outline'} size={20} color={COLORS.primary} />
              {!n.read ? <View style={styles.unreadDot} /> : null}
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.itemTitle}>{n.title}</Text>
              <Text style={styles.itemBody}>{n.message}</Text>
              <Text style={styles.itemTime}>{relTime(n.created_at)}</Text>
            </View>
            <TouchableOpacity
              testID={`notif-remove-${n.notification_id}`}
              hitSlop={{ top: 8, left: 8, right: 8, bottom: 8 }}
              onPress={() => remove(n.notification_id)}
            >
              <Ionicons name="trash-outline" size={16} color={COLORS.textMuted} />
            </TouchableOpacity>
          </TouchableOpacity>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.background },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: SPACING.md },
  title: { fontSize: 18, fontWeight: '700', color: COLORS.primary },
  linkText: { color: COLORS.accent, fontSize: 12, fontWeight: '700' },
  container: { padding: SPACING.md, gap: 8, paddingBottom: SPACING.xl * 2 },
  empty: { alignItems: 'center', padding: SPACING.xl * 2, gap: 6 },
  emptyText: { fontSize: 16, fontWeight: '600', color: COLORS.primary, marginTop: 8 },
  emptyHint: { fontSize: 12, color: COLORS.textMuted, textAlign: 'center' },
  item: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, padding: SPACING.md, backgroundColor: COLORS.surface, borderRadius: RADIUS.card, borderWidth: 1, borderColor: COLORS.border },
  itemUnread: { backgroundColor: '#F2F7FF', borderColor: '#D6E5FA' },
  iconWrap: { width: 38, height: 38, borderRadius: 19, backgroundColor: COLORS.surfaceMuted, alignItems: 'center', justifyContent: 'center', position: 'relative' },
  unreadDot: { position: 'absolute', top: 0, right: 0, width: 8, height: 8, borderRadius: 4, backgroundColor: COLORS.accent, borderWidth: 2, borderColor: COLORS.surface },
  itemTitle: { fontSize: 14, fontWeight: '700', color: COLORS.primary },
  itemBody: { fontSize: 12, color: COLORS.textMain, marginTop: 2 },
  itemTime: { fontSize: 10, color: COLORS.textMuted, marginTop: 4 },
});
