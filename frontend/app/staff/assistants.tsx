import React, { useCallback, useState } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TextInput, TouchableOpacity,
  Alert, ActivityIndicator, KeyboardAvoidingView, Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter, useFocusEffect } from 'expo-router';
import { apiRequest, useAuth } from '../../auth';
import { COLORS, SPACING, RADIUS } from '../../theme';

export default function StaffAssistants() {
  const { token } = useAuth();
  const router = useRouter();
  const [list, setList] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [phone, setPhone] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await apiRequest('/staff/assistants', { method: 'GET' }, token);
      setList(r || []);
    } catch (e: any) { Alert.alert('Error', e.message); }
    finally { setLoading(false); }
  }, [token]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const create = async () => {
    if (!name.trim() || !email.trim() || !password.trim() || password.length < 4) {
      Alert.alert('Fill all fields', 'Name, email and a password (4+ chars) are required.');
      return;
    }
    setSaving(true);
    try {
      await apiRequest('/staff/assistants', {
        method: 'POST',
        body: JSON.stringify({ name: name.trim(), email: email.trim().toLowerCase(), password, phone: phone.trim() || null }),
      }, token);
      Alert.alert('Created', `Share these login credentials with ${name.trim()}.`);
      setName(''); setEmail(''); setPassword(''); setPhone('');
      load();
    } catch (e: any) { Alert.alert('Error', e.message); }
    finally { setSaving(false); }
  };

  const remove = async (uid: string, uname: string) => {
    if (Platform.OS === 'web') {
      // @ts-ignore
      if (!window.confirm(`Remove ${uname}?`)) return;
    }
    try {
      await apiRequest(`/staff/assistants/${uid}`, { method: 'DELETE' }, token);
      load();
    } catch (e: any) { Alert.alert('Error', e.message); }
  };

  if (loading) {
    return <SafeAreaView style={styles.safe}><View style={styles.center}><ActivityIndicator size="large" color={COLORS.primary} /></View></SafeAreaView>;
  }

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
          <View style={styles.header}>
            <TouchableOpacity onPress={() => router.back()} testID="assistants-back"><Ionicons name="arrow-back" size={22} color={COLORS.primary} /></TouchableOpacity>
            <Text style={styles.title}>Staff Assistants</Text>
            <View style={{ width: 22 }} />
          </View>

          <View style={styles.infoCard}>
            <Ionicons name="information-circle-outline" size={18} color={COLORS.accent} />
            <Text style={styles.infoText}>
              Assistants get their own login to VIEW the dashboard only. They cannot edit profile, gallery, subscription, or operate the queue.
            </Text>
          </View>

          <Text style={styles.section}>CURRENT ASSISTANTS ({list.length})</Text>
          {list.length === 0 ? (
            <Text style={styles.empty}>No assistants yet. Create one below.</Text>
          ) : list.map((a) => (
            <View key={a.user_id} style={styles.row} testID={`assistant-row-${a.user_id}`}>
              <View style={styles.avatar}><Ionicons name="person" size={18} color={COLORS.primary} /></View>
              <View style={{ flex: 1 }}>
                <Text style={styles.rowName}>{a.name}</Text>
                <Text style={styles.rowMeta}>{a.email}{a.phone ? ` · ${a.phone}` : ''}</Text>
              </View>
              <TouchableOpacity
                testID={`assistant-delete-${a.user_id}`}
                onPress={() => remove(a.user_id, a.name)}
                style={styles.delBtn}
              >
                <Ionicons name="trash-outline" size={18} color={COLORS.statusDelayed} />
              </TouchableOpacity>
            </View>
          ))}

          <Text style={styles.section}>ADD NEW ASSISTANT</Text>
          <View style={styles.card}>
            <Text style={styles.label}>FULL NAME</Text>
            <TextInput testID="assistant-name" value={name} onChangeText={setName} placeholder="Nurse Mary" placeholderTextColor={COLORS.textMuted} style={styles.input} />
            <Text style={styles.label}>EMAIL</Text>
            <TextInput testID="assistant-email" value={email} onChangeText={setEmail} placeholder="mary@clinic.com" placeholderTextColor={COLORS.textMuted} style={styles.input} autoCapitalize="none" keyboardType="email-address" />
            <Text style={styles.label}>PASSWORD</Text>
            <TextInput testID="assistant-password" value={password} onChangeText={setPassword} placeholder="Strong pass" placeholderTextColor={COLORS.textMuted} style={styles.input} secureTextEntry />
            <Text style={styles.label}>PHONE (OPTIONAL)</Text>
            <TextInput testID="assistant-phone" value={phone} onChangeText={setPhone} placeholder="+91 ..." placeholderTextColor={COLORS.textMuted} style={styles.input} keyboardType="phone-pad" />
            <TouchableOpacity testID="assistant-create" onPress={create} disabled={saving} style={[styles.saveBtn, saving && { opacity: 0.6 }]}>
              {saving ? <ActivityIndicator color="#fff" /> : (
                <>
                  <Ionicons name="add" size={18} color="#fff" />
                  <Text style={styles.saveText}>Create assistant account</Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.background },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  container: { padding: SPACING.md, gap: SPACING.sm, paddingBottom: SPACING.xl * 2 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontSize: 18, fontWeight: '700', color: COLORS.primary },
  section: { fontSize: 11, letterSpacing: 1.5, color: COLORS.textMuted, fontWeight: '800', marginTop: SPACING.md },
  label: { fontSize: 10, letterSpacing: 1.5, color: COLORS.textMuted, fontWeight: '700', marginTop: 8 },
  infoCard: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderRadius: RADIUS.card, backgroundColor: '#EAF2FF', borderWidth: 1, borderColor: '#D6E5FA' },
  infoText: { flex: 1, fontSize: 11, color: COLORS.primary, lineHeight: 16 },
  card: { backgroundColor: COLORS.surface, borderRadius: RADIUS.card, padding: SPACING.md, borderWidth: 1, borderColor: COLORS.border },
  input: { borderWidth: 1, borderColor: COLORS.border, borderRadius: RADIUS.input, padding: SPACING.sm, fontSize: 14, color: COLORS.textMain, backgroundColor: COLORS.surface, marginTop: 4 },
  empty: { fontSize: 12, color: COLORS.textMuted, fontStyle: 'italic', textAlign: 'center', paddingVertical: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: RADIUS.card, backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border },
  avatar: { width: 34, height: 34, borderRadius: 17, backgroundColor: COLORS.surfaceMuted, alignItems: 'center', justifyContent: 'center' },
  rowName: { fontSize: 13, fontWeight: '700', color: COLORS.primary },
  rowMeta: { fontSize: 11, color: COLORS.textMuted, marginTop: 2 },
  delBtn: { padding: 8, borderRadius: 18, backgroundColor: COLORS.statusDelayedBg },
  saveBtn: { marginTop: SPACING.md, backgroundColor: COLORS.primary, borderRadius: RADIUS.pill, paddingVertical: 12, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8 },
  saveText: { color: '#fff', fontSize: 14, fontWeight: '700' },
});
