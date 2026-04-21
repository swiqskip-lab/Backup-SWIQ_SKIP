import React, { useState } from 'react';
import { View, Text, StyleSheet, TextInput, TouchableOpacity, Alert, ScrollView, KeyboardAvoidingView, Platform } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { apiRequest, useAuth } from '../../auth';
import { COLORS, SPACING, RADIUS } from '../../theme';
import SwiqLogo from '../../components/SwiqLogo';

export default function AdminProfile() {
  const { user, token, logout } = useAuth();
  const [cur, setCur] = useState('');
  const [next1, setNext1] = useState('');
  const [next2, setNext2] = useState('');
  const [saving, setSaving] = useState(false);

  const changePw = async () => {
    if (next1.length < 6) return Alert.alert('Weak password', 'Minimum 6 characters.');
    if (next1 !== next2) return Alert.alert('Mismatch', 'The two new passwords do not match.');
    setSaving(true);
    try {
      await apiRequest('/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ current_password: cur, new_password: next1 }),
      }, token);
      Alert.alert('Done', 'Password updated.');
      setCur(''); setNext1(''); setNext2('');
    } catch (e: any) {
      Alert.alert('Error', e.message);
    } finally { setSaving(false); }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={styles.container}>
          <View style={styles.heroCard}>
            <SwiqLogo size={72} shadow />
            <Text style={styles.name}>{user?.name || 'Admin'}</Text>
            <Text style={styles.email}>{user?.email}</Text>
            <View style={styles.roleBadge}><Ionicons name="shield-checkmark" size={12} color="#fff" /><Text style={styles.roleText}>SUPER ADMIN</Text></View>
          </View>

          <View style={styles.card}>
            <Text style={styles.cardTitle}>Change password</Text>
            <Text style={styles.cardSub}>Update the single admin password for SWIQ.</Text>
            <Text style={styles.label}>CURRENT PASSWORD</Text>
            <TextInput value={cur} onChangeText={setCur} style={styles.input} secureTextEntry placeholder="********" placeholderTextColor={COLORS.textMuted} testID="admin-cur-pw" />
            <Text style={styles.label}>NEW PASSWORD (min 6)</Text>
            <TextInput value={next1} onChangeText={setNext1} style={styles.input} secureTextEntry placeholder="********" placeholderTextColor={COLORS.textMuted} testID="admin-new-pw" />
            <Text style={styles.label}>CONFIRM NEW PASSWORD</Text>
            <TextInput value={next2} onChangeText={setNext2} style={styles.input} secureTextEntry placeholder="********" placeholderTextColor={COLORS.textMuted} testID="admin-confirm-pw" />
            <TouchableOpacity style={[styles.primary, saving && { opacity: 0.7 }]} onPress={changePw} disabled={saving} testID="admin-change-pw">
              <Text style={styles.primaryText}>{saving ? 'Saving…' : 'Update password'}</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.card}>
            <Text style={styles.cardTitle}>Security</Text>
            <Text style={styles.cardSub}>• Only one admin account exists.{'\n'}• Admin registration is blocked for the public.{'\n'}• Admin cannot be deleted via API.</Text>
          </View>

          <TouchableOpacity style={styles.logoutBtn} onPress={logout}>
            <Ionicons name="log-out-outline" size={16} color={COLORS.statusDelayed} />
            <Text style={styles.logoutText}>Log out</Text>
          </TouchableOpacity>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.background },
  container: { padding: SPACING.lg, gap: SPACING.md, paddingBottom: SPACING.xl * 2 },
  heroCard: { alignItems: 'center', padding: SPACING.lg, gap: 8, backgroundColor: COLORS.surface, borderRadius: RADIUS.card, borderWidth: 1, borderColor: COLORS.border },
  name: { fontSize: 18, fontWeight: '700', color: COLORS.primary },
  email: { fontSize: 13, color: COLORS.textMuted },
  roleBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, backgroundColor: COLORS.accent },
  roleText: { color: '#fff', fontSize: 9, fontWeight: '800', letterSpacing: 1.2 },
  card: { padding: SPACING.md, borderRadius: RADIUS.card, backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border, gap: 8 },
  cardTitle: { fontSize: 16, fontWeight: '700', color: COLORS.primary },
  cardSub: { fontSize: 12, color: COLORS.textMuted, lineHeight: 18 },
  label: { fontSize: 10, letterSpacing: 1.4, color: COLORS.textMuted, fontWeight: '700', marginTop: 6 },
  input: { padding: 12, borderRadius: RADIUS.input, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.surfaceMuted, fontSize: 15, color: COLORS.primary },
  primary: { paddingVertical: 14, alignItems: 'center', borderRadius: RADIUS.pill, backgroundColor: COLORS.primary, marginTop: 12 },
  primaryText: { color: '#fff', fontWeight: '700' },
  logoutBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, justifyContent: 'center', paddingVertical: 14, borderRadius: RADIUS.pill, backgroundColor: COLORS.statusDelayedBg },
  logoutText: { color: COLORS.statusDelayed, fontWeight: '700' },
});
