import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useNotifications } from './NotificationsProvider';
import { COLORS } from '../theme';

export default function NotificationBell({ size = 22, color }: { size?: number; color?: string }) {
  const { unread } = useNotifications();
  const router = useRouter();
  return (
    <TouchableOpacity
      testID="notification-bell"
      onPress={() => router.push('/notifications')}
      hitSlop={{ top: 8, left: 8, right: 8, bottom: 8 }}
      style={styles.wrap}
    >
      <Ionicons name="notifications-outline" size={size} color={color || COLORS.primary} />
      {unread > 0 ? (
        <View style={styles.badge}>
          <Text style={styles.badgeText}>{unread > 99 ? '99+' : unread}</Text>
        </View>
      ) : null}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  wrap: { padding: 4, position: 'relative' },
  badge: {
    position: 'absolute', top: 0, right: 0,
    minWidth: 16, height: 16, paddingHorizontal: 4,
    borderRadius: 8, backgroundColor: '#E53935',
    alignItems: 'center', justifyContent: 'center',
  },
  badgeText: { color: '#fff', fontSize: 9, fontWeight: '800' },
});
