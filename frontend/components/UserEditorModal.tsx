import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, Modal, TextInput, TouchableOpacity, ScrollView, Alert, Platform, KeyboardAvoidingView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { apiRequest } from '../auth';
import { COLORS, SPACING, RADIUS } from '../theme';

export interface AdminUserRecord {
  user_id?: string;
  email?: string;
  name?: string;
  role?: string;
  phone?: string;
  address?: string;
  service_id?: string;
  appointment_count?: number;
}

interface Props {
  visible: boolean;
  mode: 'create' | 'edit';
  allowedRoles?: string[]; // defaults to customer+staff
  initial?: AdminUserRecord;
  token: string | null;
  onClose: () => void;
  onSaved: () => void;
}

export default function UserEditorModal({ visible, mode, allowedRoles = ['customer', 'staff'], initial, token, onClose, onSaved }: Props) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [role, setRole] = useState('customer');
  const [serviceId, setServiceId] = useState('');
  const [password, setPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [pwMode, setPwMode] = useState(false);
  const [newPassword, setNewPassword] = useState('');

  useEffect(() => {
    if (visible && initial) {
      setName(initial.name || '');
      setEmail(initial.email || '');
      setPhone(initial.phone || '');
      setAddress(initial.address || '');
      setRole(initial.role || 'customer');
      setServiceId(initial.service_id || '');
      setPassword('');
      setNewPassword('');
      setPwMode(false);
    } else if (visible && mode === 'create') {
      setName(''); setEmail(''); setPhone(''); setAddress(''); setRole(allowedRoles[0]); setServiceId(''); setPassword(''); setNewPassword(''); setPwMode(false);
    }
  }, [visible]);

  const save = async () => {
    if (!name.trim() || !email.trim()) return Alert.alert('Missing', 'Name and email are required.');
    if (mode === 'create' && password.length < 6) return Alert.alert('Weak password', 'Password must be at least 6 chars.');
    setSaving(true);
    try {
      if (mode === 'create') {
        await apiRequest('/admin/users', {
          method: 'POST',
          body: JSON.stringify({ name, email, phone, address, role, password, service_id: serviceId || null }),
        }, token);
        Alert.alert('Created', `${role === 'staff' ? 'Client' : 'Customer'} created.`);
      } else if (initial?.user_id) {
        await apiRequest(`/admin/users/${initial.user_id}`, {
          method: 'PATCH',
          body: JSON.stringify({ name, email, phone, address, role, service_id: serviceId || null }),
        }, token);
        Alert.alert('Saved', 'User updated.');
      }
      onSaved();
      onClose();
    } catch (e: any) {
      Alert.alert('Error', e.message);
    } finally {
      setSaving(false);
    }
  };

  const setPasswordNow = async () => {
    if (!initial?.user_id) return;
    if (newPassword.length < 6) return Alert.alert('Weak password', 'Password must be at least 6 chars.');
    try {
      await apiRequest(`/admin/users/${initial.user_id}/set-password`, {
        method: 'POST',
        body: JSON.stringify({ new_password: newPassword }),
      }, token);
      Alert.alert('Done', 'Password reset.');
      setPwMode(false);
      setNewPassword('');
    } catch (e: any) {
      Alert.alert('Error', e.message);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <TouchableOpacity activeOpacity={1} style={styles.backdrop} onPress={onClose} />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.sheetWrap}>
        <View style={styles.sheet}>
          <View style={styles.handle} />
          <Text style={styles.title}>{mode === 'create' ? 'Create new user' : `Edit ${initial?.name || 'user'}`}</Text>
          <ScrollView contentContainerStyle={{ gap: 10 }}>
            <Text style={styles.label}>NAME</Text>
            <TextInput value={name} onChangeText={setName} style={styles.input} placeholder="Full name" placeholderTextColor={COLORS.textMuted} testID="user-editor-name" />

            <Text style={styles.label}>EMAIL</Text>
            <TextInput value={email} onChangeText={setEmail} style={styles.input} placeholder="email@example.com" placeholderTextColor={COLORS.textMuted} autoCapitalize="none" keyboardType="email-address" testID="user-editor-email" />

            <Text style={styles.label}>PHONE</Text>
            <TextInput value={phone} onChangeText={setPhone} style={styles.input} placeholder="Optional" placeholderTextColor={COLORS.textMuted} keyboardType="phone-pad" />

            <Text style={styles.label}>ADDRESS</Text>
            <TextInput value={address} onChangeText={setAddress} style={styles.input} placeholder="Optional" placeholderTextColor={COLORS.textMuted} />

            <Text style={styles.label}>ROLE</Text>
            <View style={styles.rolesRow}>
              {allowedRoles.map((r) => {
                const active = role === r;
                const label = r === 'staff' ? 'Client' : r === 'customer' ? 'Customer' : r;
                return (
                  <TouchableOpacity key={r} style={[styles.rolePill, active && styles.rolePillActive]} onPress={() => setRole(r)}>
                    <Text style={[styles.rolePillText, active && { color: '#fff' }]}>{label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {role === 'staff' ? (
              <>
                <Text style={styles.label}>LINKED SERVICE ID (optional)</Text>
                <TextInput value={serviceId} onChangeText={setServiceId} style={styles.input} placeholder="e.g. svc_demo_clinic" placeholderTextColor={COLORS.textMuted} autoCapitalize="none" />
              </>
            ) : null}

            {mode === 'create' ? (
              <>
                <Text style={styles.label}>INITIAL PASSWORD (min 6)</Text>
                <TextInput value={password} onChangeText={setPassword} style={styles.input} secureTextEntry placeholder="********" placeholderTextColor={COLORS.textMuted} />
              </>
            ) : (
              <TouchableOpacity style={styles.pwToggle} onPress={() => setPwMode((v) => !v)}>
                <Ionicons name={pwMode ? 'chevron-up' : 'key-outline'} size={14} color={COLORS.accent} />
                <Text style={styles.pwToggleText}>{pwMode ? 'Hide password reset' : 'Reset password'}</Text>
              </TouchableOpacity>
            )}

            {mode === 'edit' && pwMode ? (
              <View style={styles.pwBox}>
                <Text style={styles.label}>NEW PASSWORD (min 6)</Text>
                <TextInput value={newPassword} onChangeText={setNewPassword} style={styles.input} secureTextEntry placeholder="********" placeholderTextColor={COLORS.textMuted} />
                <TouchableOpacity style={styles.pwApply} onPress={setPasswordNow}>
                  <Text style={styles.pwApplyText}>Set new password</Text>
                </TouchableOpacity>
              </View>
            ) : null}
          </ScrollView>

          <View style={styles.actions}>
            <TouchableOpacity style={styles.cancel} onPress={onClose}><Text style={styles.cancelText}>Cancel</Text></TouchableOpacity>
            <TouchableOpacity style={[styles.save, saving && { opacity: 0.6 }]} onPress={save} disabled={saving} testID="user-editor-save">
              <Text style={styles.saveText}>{saving ? 'Saving…' : mode === 'create' ? 'Create user' : 'Save changes'}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.4)' },
  sheetWrap: { position: 'absolute', bottom: 0, left: 0, right: 0, maxHeight: '92%' },
  sheet: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: 28, borderTopRightRadius: 28,
    padding: SPACING.lg, gap: SPACING.sm, paddingBottom: SPACING.xl,
  },
  handle: { width: 40, height: 4, borderRadius: 2, backgroundColor: COLORS.border, alignSelf: 'center' },
  title: { fontSize: 18, fontWeight: '600', color: COLORS.primary, textAlign: 'center' },
  label: { fontSize: 10, letterSpacing: 1.4, color: COLORS.textMuted, fontWeight: '700', marginTop: 4 },
  input: { padding: 12, borderRadius: RADIUS.input, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.surfaceMuted, fontSize: 15, color: COLORS.primary },
  rolesRow: { flexDirection: 'row', gap: 8 },
  rolePill: { flex: 1, paddingVertical: 10, alignItems: 'center', borderRadius: RADIUS.pill, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.surfaceMuted },
  rolePillActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  rolePillText: { fontSize: 13, fontWeight: '700', color: COLORS.primary },
  pwToggle: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'center', paddingVertical: 6 },
  pwToggleText: { color: COLORS.accent, fontWeight: '600', fontSize: 13 },
  pwBox: { padding: 12, borderRadius: RADIUS.input, backgroundColor: COLORS.surfaceMuted, borderWidth: 1, borderColor: COLORS.border, gap: 8 },
  pwApply: { alignSelf: 'flex-start', paddingHorizontal: 14, paddingVertical: 10, borderRadius: RADIUS.pill, backgroundColor: COLORS.accent },
  pwApplyText: { color: '#fff', fontWeight: '700', fontSize: 12 },
  actions: { flexDirection: 'row', gap: SPACING.sm, marginTop: SPACING.sm },
  cancel: { flex: 1, paddingVertical: 14, alignItems: 'center', borderRadius: RADIUS.pill, backgroundColor: COLORS.surfaceMuted },
  cancelText: { color: COLORS.textMain, fontWeight: '500' },
  save: { flex: 2, paddingVertical: 14, alignItems: 'center', borderRadius: RADIUS.pill, backgroundColor: COLORS.primary },
  saveText: { color: '#fff', fontWeight: '700' },
});
