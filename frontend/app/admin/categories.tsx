import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Alert, ActivityIndicator, RefreshControl, Modal, TextInput, KeyboardAvoidingView, Platform } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from 'expo-router';
import { apiRequest, useAuth } from '../../auth';
import { COLORS, SPACING, RADIUS } from '../../theme';

interface Category { slug: string; label: string; icon: string }

export default function CategoriesScreen() {
  const { token } = useAuth();
  const [cats, setCats] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [slug, setSlug] = useState('');
  const [label, setLabel] = useState('');
  const [icon, setIcon] = useState('apps-outline');
  const [saving, setSaving] = useState(false);

  const load = async () => {
    try {
      const data = await apiRequest('/categories', { method: 'GET' }, token);
      setCats(data || []);
    } catch {}
    finally { setLoading(false); setRefreshing(false); }
  };

  useFocusEffect(useCallback(() => { load(); }, []));

  const create = async () => {
    if (!slug.trim() || !label.trim()) return Alert.alert('Missing', 'Slug and label are required.');
    setSaving(true);
    try {
      await apiRequest('/admin/categories', { method: 'POST', body: JSON.stringify({ slug: slug.trim().toLowerCase(), label: label.trim(), icon: icon.trim() || 'apps-outline' }) }, token);
      setModalOpen(false);
      setSlug(''); setLabel(''); setIcon('apps-outline');
      load();
    } catch (e: any) {
      Alert.alert('Error', e.message);
    } finally { setSaving(false); }
  };

  const remove = (c: Category) => {
    Alert.alert('Delete category?', `Remove "${c.label}"? Will fail if any client is using it.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: async () => {
        try {
          await apiRequest(`/admin/categories/${c.slug}`, { method: 'DELETE' }, token);
          load();
        } catch (e: any) {
          Alert.alert('Cannot delete', e.message);
        }
      }},
    ]);
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.head}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Categories</Text>
          <Text style={styles.sub}>Service types clients can pick · {cats.length}</Text>
        </View>
        <TouchableOpacity style={styles.addBtn} onPress={() => setModalOpen(true)}>
          <Ionicons name="add" size={18} color="#fff" />
          <Text style={styles.addText}>New</Text>
        </TouchableOpacity>
      </View>

      {loading ? <View style={styles.center}><ActivityIndicator color={COLORS.primary} /></View> : (
        <ScrollView
          contentContainerStyle={{ padding: SPACING.md, gap: SPACING.sm, paddingBottom: SPACING.xl * 2 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} />}
        >
          {cats.map((c) => (
            <View key={c.slug} style={styles.card}>
              <View style={styles.iconCircle}><Ionicons name={c.icon as any} size={20} color="#fff" /></View>
              <View style={{ flex: 1 }}>
                <Text style={styles.catLabel}>{c.label}</Text>
                <Text style={styles.catSlug}>/{c.slug}</Text>
              </View>
              <TouchableOpacity style={styles.deleteBtn} onPress={() => remove(c)}>
                <Ionicons name="trash-outline" size={18} color={COLORS.statusDelayed} />
              </TouchableOpacity>
            </View>
          ))}
          {cats.length === 0 ? <Text style={styles.empty}>No categories yet.</Text> : null}
        </ScrollView>
      )}

      <Modal visible={modalOpen} transparent animationType="slide" onRequestClose={() => setModalOpen(false)}>
        <TouchableOpacity activeOpacity={1} style={styles.backdrop} onPress={() => setModalOpen(false)} />
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.sheetWrap}>
          <View style={styles.sheet}>
            <View style={styles.handle} />
            <Text style={styles.modalTitle}>Add category</Text>
            <Text style={styles.label}>SLUG (lowercase, no spaces)</Text>
            <TextInput value={slug} onChangeText={(t) => setSlug(t.toLowerCase().replace(/\s+/g, '_'))} autoCapitalize="none" style={styles.input} placeholder="e.g. pharmacy" placeholderTextColor={COLORS.textMuted} />
            <Text style={styles.label}>LABEL</Text>
            <TextInput value={label} onChangeText={setLabel} style={styles.input} placeholder="e.g. Pharmacy" placeholderTextColor={COLORS.textMuted} />
            <Text style={styles.label}>IONICON NAME</Text>
            <TextInput value={icon} onChangeText={setIcon} style={styles.input} placeholder="e.g. medical-outline" placeholderTextColor={COLORS.textMuted} autoCapitalize="none" />
            <TouchableOpacity style={[styles.primary, saving && { opacity: 0.7 }]} onPress={create} disabled={saving}>
              <Text style={styles.primaryText}>{saving ? 'Creating…' : 'Create category'}</Text>
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.background },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  head: { flexDirection: 'row', padding: SPACING.lg, gap: SPACING.sm, alignItems: 'center' },
  title: { fontSize: 22, fontWeight: '700', color: COLORS.primary },
  sub: { fontSize: 12, color: COLORS.textMuted, marginTop: 2 },
  addBtn: { flexDirection: 'row', gap: 6, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 999, backgroundColor: COLORS.primary, alignItems: 'center' },
  addText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  card: { flexDirection: 'row', alignItems: 'center', padding: SPACING.md, borderRadius: RADIUS.card, backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border, gap: SPACING.sm },
  iconCircle: { width: 40, height: 40, borderRadius: 20, backgroundColor: COLORS.accent, alignItems: 'center', justifyContent: 'center' },
  catLabel: { fontSize: 15, fontWeight: '700', color: COLORS.primary },
  catSlug: { fontSize: 11, color: COLORS.textMuted, marginTop: 2 },
  deleteBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: COLORS.statusDelayedBg, alignItems: 'center', justifyContent: 'center' },
  empty: { textAlign: 'center', color: COLORS.textMuted, fontStyle: 'italic', marginTop: 40 },
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.4)' },
  sheetWrap: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  sheet: { backgroundColor: COLORS.surface, borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: SPACING.lg, paddingBottom: SPACING.xl, gap: 10 },
  handle: { width: 40, height: 4, borderRadius: 2, backgroundColor: COLORS.border, alignSelf: 'center' },
  modalTitle: { fontSize: 18, fontWeight: '600', color: COLORS.primary, textAlign: 'center' },
  label: { fontSize: 10, letterSpacing: 1.4, color: COLORS.textMuted, fontWeight: '700', marginTop: 4 },
  input: { padding: 12, borderRadius: RADIUS.input, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.surfaceMuted, fontSize: 15, color: COLORS.primary },
  primary: { paddingVertical: 14, alignItems: 'center', borderRadius: RADIUS.pill, backgroundColor: COLORS.primary, marginTop: 12 },
  primaryText: { color: '#fff', fontWeight: '700' },
});
