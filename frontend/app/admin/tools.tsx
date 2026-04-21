import React, { useState } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TextInput, TouchableOpacity,
  Alert, ActivityIndicator, KeyboardAvoidingView, Platform, Linking,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { apiRequest, useAuth } from '../../auth';
import { COLORS, SPACING, RADIUS } from '../../theme';

const BACKEND = process.env.EXPO_PUBLIC_BACKEND_URL as string;

export default function AdminTools() {
  const { token } = useAuth();
  const router = useRouter();

  const [role, setRole] = useState<'all' | 'customer' | 'staff'>('all');
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);

  const send = async () => {
    if (!title.trim() || !message.trim()) {
      Alert.alert('Fill both fields', 'Title and message are required.');
      return;
    }
    setSending(true);
    try {
      const r = await apiRequest('/admin/broadcast', {
        method: 'POST',
        body: JSON.stringify({ role, title: title.trim(), message: message.trim() }),
      }, token);
      Alert.alert('Broadcast sent', `${r.sent} user(s) received this announcement.`);
      setTitle(''); setMessage('');
    } catch (e: any) {
      Alert.alert('Error', e.message);
    } finally { setSending(false); }
  };

  const downloadCsv = async (kind: 'customers' | 'clients' | 'appointments') => {
    try {
      const url = `${BACKEND}/api/admin/export/${kind}.csv`;
      if (Platform.OS === 'web') {
        // fetch with token → blob → object URL → click
        const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const blob = await res.blob();
        // @ts-ignore
        const href = window.URL.createObjectURL(blob);
        // @ts-ignore
        const a = document.createElement('a');
        a.href = href; a.download = `${kind}.csv`;
        // @ts-ignore
        document.body.appendChild(a); a.click();
        // @ts-ignore
        a.remove(); window.URL.revokeObjectURL(href);
      } else {
        // Mobile: share via Linking with token in header isn't possible; we fetch and share the text.
        const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const text = await res.text();
        const dataUri = `data:text/csv;charset=utf-8,${encodeURIComponent(text)}`;
        Linking.openURL(dataUri).catch(() => Alert.alert('Copy this CSV', text.slice(0, 500) + '…'));
      }
    } catch (e: any) {
      Alert.alert('Export failed', e.message);
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.container}>
          <View style={styles.header}>
            <TouchableOpacity onPress={() => router.back()} testID="tools-back"><Ionicons name="arrow-back" size={22} color={COLORS.primary} /></TouchableOpacity>
            <Text style={styles.title}>Tools</Text>
            <View style={{ width: 22 }} />
          </View>

          <Text style={styles.section}>📢 BROADCAST ANNOUNCEMENT</Text>
          <View style={styles.card}>
            <Text style={styles.label}>AUDIENCE</Text>
            <View style={styles.modeRow}>
              {(['all', 'customer', 'staff'] as const).map((r) => (
                <TouchableOpacity
                  key={r}
                  testID={`broadcast-role-${r}`}
                  onPress={() => setRole(r)}
                  style={[styles.pill, role === r && styles.pillActive]}
                >
                  <Text style={[styles.pillText, role === r && { color: '#fff' }]}>
                    {r === 'all' ? 'Everyone' : r === 'customer' ? 'Customers' : 'Clients'}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
            <Text style={styles.label}>TITLE</Text>
            <TextInput
              testID="broadcast-title"
              value={title}
              onChangeText={setTitle}
              placeholder="🎉 Exciting news"
              placeholderTextColor={COLORS.textMuted}
              style={styles.input}
            />
            <Text style={styles.label}>MESSAGE</Text>
            <TextInput
              testID="broadcast-msg"
              value={message}
              onChangeText={setMessage}
              placeholder="What do you want to announce?"
              placeholderTextColor={COLORS.textMuted}
              style={[styles.input, { height: 100, textAlignVertical: 'top' }]}
              multiline
            />
            <TouchableOpacity testID="broadcast-send" disabled={sending} onPress={send} style={[styles.sendBtn, sending && { opacity: 0.6 }]}>
              {sending ? <ActivityIndicator color="#fff" /> : (
                <>
                  <Ionicons name="megaphone" size={16} color="#fff" />
                  <Text style={styles.sendText}>Send announcement</Text>
                </>
              )}
            </TouchableOpacity>
            <Text style={styles.hint}>Recipients get an instant toast + bell notification.</Text>
          </View>

          <Text style={styles.section}>📊 CSV EXPORT</Text>
          <View style={styles.card}>
            {([
              { key: 'customers', label: 'Customers', sub: 'All registered users', icon: 'people-outline' },
              { key: 'clients', label: 'Clients', sub: 'Service providers', icon: 'briefcase-outline' },
              { key: 'appointments', label: 'Appointments', sub: 'All bookings ever', icon: 'calendar-outline' },
            ] as const).map((it) => (
              <TouchableOpacity
                key={it.key}
                testID={`csv-export-${it.key}`}
                onPress={() => downloadCsv(it.key)}
                style={styles.exportRow}
              >
                <Ionicons name={it.icon as any} size={22} color={COLORS.primary} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.exportTitle}>{it.label}</Text>
                  <Text style={styles.exportSub}>{it.sub}</Text>
                </View>
                <Ionicons name="download-outline" size={20} color={COLORS.accent} />
              </TouchableOpacity>
            ))}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.background },
  container: { padding: SPACING.lg, gap: SPACING.sm, paddingBottom: SPACING.xl * 2 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontSize: 18, fontWeight: '700', color: COLORS.primary },
  section: { fontSize: 11, letterSpacing: 2, color: COLORS.textMuted, fontWeight: '800', marginTop: SPACING.md, marginBottom: 2 },
  label: { fontSize: 10, letterSpacing: 1.5, color: COLORS.textMuted, fontWeight: '700', marginTop: 8 },
  hint: { fontSize: 11, color: COLORS.textMuted, fontStyle: 'italic', marginTop: 8 },
  input: { borderWidth: 1, borderColor: COLORS.border, borderRadius: RADIUS.input, padding: SPACING.sm, fontSize: 14, color: COLORS.textMain, backgroundColor: COLORS.surface, marginTop: 4 },
  card: { backgroundColor: COLORS.surface, borderRadius: RADIUS.card, padding: SPACING.md, borderWidth: 1, borderColor: COLORS.border, gap: 4 },
  modeRow: { flexDirection: 'row', gap: 8, marginTop: 6 },
  pill: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: RADIUS.pill, backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border },
  pillActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  pillText: { fontSize: 12, fontWeight: '700', color: COLORS.textMain },
  sendBtn: { marginTop: SPACING.md, backgroundColor: COLORS.accent, borderRadius: RADIUS.pill, paddingVertical: 12, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8 },
  sendText: { color: '#fff', fontSize: 14, fontWeight: '700' },
  exportRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderTopWidth: 1, borderTopColor: COLORS.border },
  exportTitle: { fontSize: 14, fontWeight: '700', color: COLORS.primary },
  exportSub: { fontSize: 11, color: COLORS.textMuted, marginTop: 2 },
});
