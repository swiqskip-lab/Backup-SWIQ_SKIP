import React from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Alert } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useAuth } from '../../auth';
import { COLORS, SPACING, RADIUS } from '../../theme';

interface MenuItem {
  key: string;
  title: string;
  subtitle: string;
  icon: any;
  color: string;
  href?: string;
  onPress?: () => void;
}

export default function AdminMenu() {
  const router = useRouter();
  const { user, logout } = useAuth();

  const onLogout = () => {
    Alert.alert('Sign out', 'Are you sure you want to sign out of this admin session?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out', style: 'destructive', onPress: () => logout() },
    ]);
  };

  const sections: { title: string; items: MenuItem[] }[] = [
    {
      title: 'MANAGE',
      items: [
        { key: 'clients', title: 'Clients', subtitle: 'Staff, owners, doctors', icon: 'briefcase-outline', color: COLORS.accent, href: '/admin/clients' },
        { key: 'customers', title: 'Customers', subtitle: 'End-users & history', icon: 'people-outline', color: COLORS.accent, href: '/admin/customers' },
        { key: 'categories', title: 'Categories', subtitle: 'Clinic, Salon, Generic…', icon: 'grid-outline', color: COLORS.accent, href: '/admin/categories' },
      ],
    },
    {
      title: 'INSIGHTS & TOOLS',
      items: [
        { key: 'appointments', title: 'All appointments', subtitle: 'Global list with filters', icon: 'calendar-outline', color: COLORS.primary, href: '/admin/stats/appointments' },
        { key: 'subscription', title: 'Subscriptions', subtitle: 'Plans, trials, billing', icon: 'card-outline', color: COLORS.primary, href: '/admin/subscription' },
        { key: 'tools', title: 'Broadcast & Export', subtitle: 'Announcements, CSV dumps', icon: 'construct-outline', color: COLORS.primary, href: '/admin/tools' },
      ],
    },
    {
      title: 'ACCOUNT',
      items: [
        { key: 'profile', title: 'Admin profile', subtitle: 'Email, password, session', icon: 'shield-checkmark-outline', color: COLORS.textMain, href: '/admin/profile' },
        { key: 'logout', title: 'Sign out', subtitle: 'End this admin session', icon: 'log-out-outline', color: COLORS.statusDelayed, onPress: onLogout },
      ],
    },
  ];

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={styles.container}>
        <View style={styles.header}>
          <View style={styles.avatar}>
            <Ionicons name="shield-checkmark" size={26} color="#fff" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.headerName}>{user?.name || 'Administrator'}</Text>
            <Text style={styles.headerSub}>{user?.email}</Text>
          </View>
          <View style={styles.adminPill}>
            <Text style={styles.adminPillText}>ADMIN</Text>
          </View>
        </View>

        {/* Quick row — top actions always visible */}
        <View style={styles.quickRow}>
          <TouchableOpacity style={styles.quickCard} onPress={() => router.push('/admin/')} testID="menu-quick-dashboard">
            <Ionicons name="speedometer" size={22} color={COLORS.accent} />
            <Text style={styles.quickLabel}>Dashboard</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.quickCard} onPress={() => router.push('/admin/live')} testID="menu-quick-live">
            <Ionicons name="pulse" size={22} color={COLORS.statusRunning} />
            <Text style={styles.quickLabel}>Live clients</Text>
          </TouchableOpacity>
        </View>

        {sections.map((sec) => (
          <View key={sec.title} style={{ gap: SPACING.sm }}>
            <Text style={styles.sectionLabel}>{sec.title}</Text>
            <View style={styles.card}>
              {sec.items.map((it, i) => (
                <TouchableOpacity
                  key={it.key}
                  testID={`menu-item-${it.key}`}
                  onPress={() => (it.onPress ? it.onPress() : (it.href && router.push(it.href as any)))}
                  style={[styles.row, i !== sec.items.length - 1 && styles.rowDivider]}
                  activeOpacity={0.6}
                >
                  <View style={[styles.iconBox, { backgroundColor: it.color + '1A' }]}>
                    <Ionicons name={it.icon} size={20} color={it.color} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.rowTitle, it.key === 'logout' && { color: COLORS.statusDelayed }]}>
                      {it.title}
                    </Text>
                    <Text style={styles.rowSubtitle}>{it.subtitle}</Text>
                  </View>
                  <Ionicons name="chevron-forward" size={16} color={COLORS.textMuted} />
                </TouchableOpacity>
              ))}
            </View>
          </View>
        ))}

        <Text style={styles.footer}>QueueLive · Admin v1.0</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.background },
  container: { padding: SPACING.lg, gap: SPACING.lg, paddingBottom: SPACING.xl * 2 },
  header: {
    flexDirection: 'row', alignItems: 'center', gap: SPACING.md,
    padding: SPACING.md, backgroundColor: COLORS.surface,
    borderRadius: RADIUS.card, borderWidth: 1, borderColor: COLORS.border,
  },
  avatar: {
    width: 52, height: 52, borderRadius: 26,
    backgroundColor: COLORS.primary,
    alignItems: 'center', justifyContent: 'center',
  },
  headerName: { fontSize: 16, fontWeight: '700', color: COLORS.primary },
  headerSub: { fontSize: 12, color: COLORS.textMuted, marginTop: 2 },
  adminPill: {
    paddingHorizontal: 10, paddingVertical: 4,
    borderRadius: RADIUS.pill, backgroundColor: COLORS.primary,
  },
  adminPillText: { color: '#fff', fontSize: 10, fontWeight: '800', letterSpacing: 1.5 },

  quickRow: { flexDirection: 'row', gap: SPACING.sm },
  quickCard: {
    flex: 1, alignItems: 'center', gap: 8,
    padding: SPACING.md,
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.card,
    borderWidth: 1, borderColor: COLORS.border,
  },
  quickLabel: { fontSize: 12, fontWeight: '700', color: COLORS.primary },

  sectionLabel: {
    fontSize: 10, letterSpacing: 1.8, fontWeight: '800',
    color: COLORS.textMuted, marginLeft: 4,
  },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.card,
    borderWidth: 1, borderColor: COLORS.border,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: SPACING.md,
    paddingVertical: 14, paddingHorizontal: SPACING.md,
  },
  rowDivider: { borderBottomWidth: 1, borderBottomColor: COLORS.border },
  iconBox: {
    width: 40, height: 40, borderRadius: 12,
    alignItems: 'center', justifyContent: 'center',
  },
  rowTitle: { fontSize: 15, fontWeight: '700', color: COLORS.primary },
  rowSubtitle: { fontSize: 12, color: COLORS.textMuted, marginTop: 2 },

  footer: {
    fontSize: 11, color: COLORS.textMuted,
    textAlign: 'center', marginTop: SPACING.md,
  },
});
