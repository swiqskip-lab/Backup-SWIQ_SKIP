import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ScrollView, Image } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { apiRequest, useAuth } from '../../auth';
import { COLORS, SPACING, RADIUS } from '../../theme';

export default function Profile() {
  const { user, token, logout } = useAuth();
  const router = useRouter();
  const [subMeta, setSubMeta] = useState<{ enabled: boolean; status: string; days_left: number } | null>(null);

  useFocusEffect(
    useCallback(() => {
      if (user?.role !== 'staff') { setSubMeta(null); return; }
      (async () => {
        try {
          const r = await apiRequest('/subscription/mine', { method: 'GET' }, token);
          if (r?.applicable) {
            setSubMeta({
              enabled: !!r.enabled,
              status: r.subscription?.status,
              days_left: r.subscription?.days_left || 0,
            });
          }
        } catch {}
      })();
    }, [user?.role, token])
  );

  if (!user) return null;

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.container}>
        <View style={styles.avatarBox}>
          {(user as any).photo ? (
            <Image source={{ uri: (user as any).photo }} style={{ width: 96, height: 96, borderRadius: 48 }} />
          ) : (
            <Text style={styles.avatarText}>{user.name.charAt(0).toUpperCase()}</Text>
          )}
        </View>
        <Text style={styles.name}>{user.name}</Text>
        <Text style={styles.email}>{user.email}</Text>
        {(user as any).phone ? <Text style={styles.email}>{(user as any).phone}</Text> : null}

        <View style={styles.rolePill}>
          <Text style={styles.roleText}>{user.role.toUpperCase()}</Text>
        </View>

        {!(user.role === 'staff' && (user as any).staff_role === 'assistant') ? (
          <TouchableOpacity
            testID="profile-edit-btn"
            style={styles.actionCard}
            onPress={() => router.push('/edit-profile')}
          >
            <Ionicons name="person-circle-outline" size={24} color={COLORS.primary} />
            <View style={{ flex: 1 }}>
              <Text style={styles.actionTitle}>Edit profile</Text>
              <Text style={styles.actionSub}>Name, phone, address, photo</Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color={COLORS.textMuted} />
          </TouchableOpacity>
        ) : (
          <View style={[styles.actionCard, { backgroundColor: '#FFF3D6', borderColor: '#F0D088', borderWidth: 1 }]}>
            <Ionicons name="lock-closed-outline" size={22} color="#8B6B00" />
            <View style={{ flex: 1 }}>
              <Text style={[styles.actionTitle, { color: '#8B6B00' }]}>View-only account</Text>
              <Text style={[styles.actionSub, { color: '#8B6B00' }]}>Ask the doctor to update your profile</Text>
            </View>
          </View>
        )}

        {(user.role === 'staff' || user.role === 'admin') && (
          <TouchableOpacity
            testID="profile-staff-dashboard-btn"
            style={styles.actionCard}
            onPress={() => router.replace(user.role === 'admin' ? '/admin' : '/staff')}
          >
            <Ionicons name="grid-outline" size={24} color={COLORS.primary} />
            <View style={{ flex: 1 }}>
              <Text style={styles.actionTitle}>{user.role === 'admin' ? 'Admin Console' : 'Client Dashboard'}</Text>
              <Text style={styles.actionSub}>{user.role === 'admin' ? 'Manage all services' : 'Manage your live queue'}</Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color={COLORS.textMuted} />
          </TouchableOpacity>
        )}

        {user.role === 'staff' && subMeta && subMeta.enabled ? (
          <TouchableOpacity
            testID="profile-subscription-btn"
            style={styles.actionCard}
            onPress={() => router.push('/subscription')}
          >
            <Ionicons name="card-outline" size={24} color={COLORS.primary} />
            <View style={{ flex: 1 }}>
              <Text style={styles.actionTitle}>Subscription</Text>
              <Text style={styles.actionSub}>
                {subMeta.status === 'trial' ? `${subMeta.days_left}-day trial · tap to upgrade` :
                 subMeta.status === 'active' ? `Active · ${subMeta.days_left} days left` :
                 'Expired · renew to reactivate'}
              </Text>
            </View>
            {subMeta.status === 'expired' ? (
              <View style={styles.badgeDanger}><Text style={styles.badgeDangerText}>RENEW</Text></View>
            ) : subMeta.status === 'trial' ? (
              <View style={styles.badgeTrial}><Text style={styles.badgeTrialText}>TRIAL</Text></View>
            ) : (
              <View style={styles.badgeActive}><Text style={styles.badgeActiveText}>ACTIVE</Text></View>
            )}
            <Ionicons name="chevron-forward" size={20} color={COLORS.textMuted} />
          </TouchableOpacity>
        ) : null}

        {user.role === 'admin' && (
          <TouchableOpacity
            testID="profile-admin-btn"
            style={styles.actionCard}
            onPress={() => router.replace('/admin')}
          >
            <Ionicons name="shield-checkmark-outline" size={24} color={COLORS.primary} />
            <View style={{ flex: 1 }}>
              <Text style={styles.actionTitle}>Admin Console</Text>
              <Text style={styles.actionSub}>Manage all services</Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color={COLORS.textMuted} />
          </TouchableOpacity>
        )}

        <TouchableOpacity
          testID="profile-logout-btn"
          style={styles.logoutBtn}
          onPress={async () => {
            await logout();
            router.replace('/login');
          }}
        >
          <Ionicons name="log-out-outline" size={20} color={COLORS.statusDelayed} />
          <Text style={styles.logoutText}>Sign out</Text>
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.background },
  container: { padding: SPACING.lg, gap: SPACING.md, alignItems: 'center', paddingTop: SPACING.xl },
  avatarBox: {
    width: 96, height: 96, borderRadius: 48,
    backgroundColor: COLORS.primary,
    alignItems: 'center', justifyContent: 'center',
    marginBottom: SPACING.md,
  },
  avatarText: { fontSize: 40, color: '#fff', fontWeight: '300' },
  name: { fontSize: 24, fontWeight: '500', color: COLORS.primary },
  email: { fontSize: 14, color: COLORS.textMuted },
  rolePill: {
    paddingHorizontal: SPACING.md,
    paddingVertical: 6,
    borderRadius: RADIUS.pill,
    backgroundColor: COLORS.surfaceMuted,
    marginTop: SPACING.sm,
  },
  roleText: { fontSize: 11, letterSpacing: 2, color: COLORS.textMuted, fontWeight: '700' },
  actionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.input,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: SPACING.md,
    width: '100%',
    marginTop: SPACING.md,
  },
  actionTitle: { fontSize: 15, fontWeight: '600', color: COLORS.textMain },
  actionSub: { fontSize: 12, color: COLORS.textMuted, marginTop: 2 },
  logoutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: SPACING.md,
    marginTop: SPACING.xl,
  },
  logoutText: { color: COLORS.statusDelayed, fontSize: 15, fontWeight: '500' },
  badgeDanger: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: RADIUS.pill, backgroundColor: COLORS.statusDelayedBg },
  badgeDangerText: { color: COLORS.statusDelayed, fontSize: 10, fontWeight: '800', letterSpacing: 1 },
  badgeTrial: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: RADIUS.pill, backgroundColor: '#FFF3D6' },
  badgeTrialText: { color: '#8B6B00', fontSize: 10, fontWeight: '800', letterSpacing: 1 },
  badgeActive: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: RADIUS.pill, backgroundColor: '#E0F7E9' },
  badgeActiveText: { color: '#1F6B3A', fontSize: 10, fontWeight: '800', letterSpacing: 1 },
});
