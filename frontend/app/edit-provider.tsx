import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  Image,
  ScrollView,
  Alert,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { apiRequest, useAuth } from '../auth';
import { COLORS, SPACING, RADIUS } from '../theme';

export default function EditProvider() {
  const { user, token } = useAuth();
  const router = useRouter();
  const [services, setServices] = useState<any[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [service, setService] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const all = await apiRequest('/services', { method: 'GET' }, token);
        setServices(all);
        const initId = user?.service_id || all[0]?.service_id;
        if (initId) {
          setSelected(initId);
          const s = await apiRequest(`/services/${initId}`, { method: 'GET' }, token);
          setService(s);
        }
      } finally {
        setLoading(false);
      }
    })();
  }, [token, user?.service_id]);

  const switchService = async (id: string) => {
    setSelected(id);
    setLoading(true);
    try {
      const s = await apiRequest(`/services/${id}`, { method: 'GET' }, token);
      setService(s);
    } finally {
      setLoading(false);
    }
  };

  const update = (patch: any) => setService((prev: any) => ({ ...prev, ...patch }));

  const pickPhotos = async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Permission needed', 'Enable photo library access.');
      return;
    }
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      quality: 0.5,
      base64: true,
      allowsMultipleSelection: true,
      selectionLimit: 6,
    });
    if (!res.canceled && res.assets?.length) {
      const added = res.assets
        .filter((a: any) => a.base64)
        .map((a: any) => `data:image/jpeg;base64,${a.base64}`);
      update({ gallery: [...(service.gallery || []), ...added] });
    }
  };

  const removePhoto = (idx: number) => {
    const next = [...(service.gallery || [])];
    next.splice(idx, 1);
    update({ gallery: next });
  };

  const save = async () => {
    if (!selected || !service) return;
    setSaving(true);
    try {
      await apiRequest(`/services/${selected}/availability`, {
        method: 'POST',
        body: JSON.stringify({
          provider_email: service.provider_email || '',
          map_url: service.map_url || '',
          gallery: service.gallery || [],
          description: service.description || '',
          working_hours_start: service.working_hours_start,
          working_hours_end: service.working_hours_end,
          slot_minutes: service.slot_minutes,
          slot_capacity: service.slot_capacity,
        }),
      }, token);
      Alert.alert('Saved', 'Provider profile updated. Customers will see these changes immediately.');
      router.back();
    } catch (e: any) {
      Alert.alert('Error', e.message);
    } finally {
      setSaving(false);
    }
  };

  if (loading || !service) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.center}><ActivityIndicator size="large" color={COLORS.primary} /></View>
      </SafeAreaView>
    );
  }

  const isAdmin = user?.role === 'admin';

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
          <View style={styles.headerRow}>
            <TouchableOpacity testID="edit-provider-back" onPress={() => router.back()}>
              <Ionicons name="arrow-back" size={22} color={COLORS.primary} />
            </TouchableOpacity>
            <Text style={styles.title}>Edit provider profile</Text>
            <View style={{ width: 22 }} />
          </View>

          {isAdmin ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
              {services.map((s) => (
                <TouchableOpacity
                  key={s.service_id}
                  testID={`edit-provider-svc-${s.service_id}`}
                  onPress={() => switchService(s.service_id)}
                  style={[styles.svcPill, selected === s.service_id && styles.svcPillActive]}
                >
                  <Text style={[styles.svcPillText, selected === s.service_id && { color: '#fff' }]}>
                    {s.name}
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          ) : null}

          <Text style={styles.serviceName}>{service.name}</Text>
          <View style={styles.codeDisplay}>
            <Text style={styles.codeHint}>Provider code (auto-generated)</Text>
            <Text style={styles.codeText}>{service.client_code}</Text>
          </View>

          <Text style={styles.label}>DESCRIPTION</Text>
          <TextInput
            testID="edit-provider-description"
            value={service.description || ''}
            onChangeText={(t) => update({ description: t })}
            placeholder="Tell customers what you offer"
            placeholderTextColor={COLORS.textMuted}
            style={[styles.input, { minHeight: 80 }]}
            multiline
          />

          <Text style={styles.label}>CONTACT EMAIL</Text>
          <TextInput
            testID="edit-provider-email"
            value={service.provider_email || ''}
            onChangeText={(t) => update({ provider_email: t })}
            placeholder="hello@yourclinic.com"
            placeholderTextColor={COLORS.textMuted}
            style={styles.input}
            keyboardType="email-address"
            autoCapitalize="none"
          />

          <Text style={styles.label}>GOOGLE MAPS / DIRECTIONS URL</Text>
          <TextInput
            testID="edit-provider-map"
            value={service.map_url || ''}
            onChangeText={(t) => update({ map_url: t })}
            placeholder="https://maps.google.com/?q=Your+Address"
            placeholderTextColor={COLORS.textMuted}
            style={styles.input}
            autoCapitalize="none"
          />
          <Text style={styles.hint}>
            Open maps.google.com → find your place → Share → Copy link → paste above.
          </Text>

          <Text style={styles.label}>GALLERY PHOTOS</Text>
          <View style={styles.galleryWrap}>
            {(service.gallery || []).map((g: string, i: number) => (
              <View key={i} style={styles.thumbWrap}>
                <Image source={{ uri: g }} style={styles.thumb} />
                <TouchableOpacity
                  testID={`edit-provider-photo-remove-${i}`}
                  style={styles.removeBtn}
                  onPress={() => removePhoto(i)}
                >
                  <Ionicons name="close" size={14} color="#fff" />
                </TouchableOpacity>
              </View>
            ))}
            <TouchableOpacity testID="edit-provider-add-photo" onPress={pickPhotos} style={styles.addBtn}>
              <Ionicons name="add" size={32} color={COLORS.textMuted} />
              <Text style={styles.addText}>Add photos</Text>
            </TouchableOpacity>
          </View>

          <TouchableOpacity
            testID="edit-provider-save"
            style={[styles.saveBtn, saving && { opacity: 0.6 }]}
            onPress={save}
            disabled={saving}
          >
            {saving ? <ActivityIndicator color="#fff" /> : (
              <Text style={styles.saveText}>Save changes</Text>
            )}
          </TouchableOpacity>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.background },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  container: { padding: SPACING.lg, gap: SPACING.sm, paddingBottom: SPACING.xl * 2 },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: SPACING.sm },
  title: { fontSize: 18, fontWeight: '600', color: COLORS.primary },
  svcPill: { paddingHorizontal: SPACING.md, paddingVertical: 8, borderRadius: RADIUS.pill, backgroundColor: COLORS.surfaceMuted },
  svcPillActive: { backgroundColor: COLORS.primary },
  svcPillText: { color: COLORS.textMain, fontSize: 13 },
  serviceName: { fontSize: 24, fontWeight: '500', color: COLORS.primary, marginTop: SPACING.sm },
  codeDisplay: { padding: SPACING.sm, backgroundColor: COLORS.surfaceMuted, borderRadius: RADIUS.input, marginBottom: SPACING.sm },
  codeHint: { fontSize: 10, color: COLORS.textMuted, letterSpacing: 1, fontWeight: '600' },
  codeText: { fontSize: 18, fontWeight: '700', color: COLORS.primary, letterSpacing: 2, marginTop: 2 },
  label: { fontSize: 11, letterSpacing: 1.5, color: COLORS.textMuted, fontWeight: '700', marginTop: SPACING.md },
  input: {
    borderWidth: 1, borderColor: COLORS.border, borderRadius: RADIUS.input,
    padding: SPACING.md, fontSize: 15, color: COLORS.textMain,
    backgroundColor: COLORS.surface, textAlignVertical: 'top',
    marginTop: 6,
  },
  hint: { fontSize: 11, color: COLORS.textMuted, marginTop: 4, fontStyle: 'italic' },
  galleryWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
  thumbWrap: { position: 'relative' },
  thumb: { width: 100, height: 100, borderRadius: RADIUS.input, backgroundColor: COLORS.surfaceMuted },
  removeBtn: {
    position: 'absolute', top: 4, right: 4,
    width: 22, height: 22, borderRadius: 11,
    backgroundColor: COLORS.statusDelayed,
    alignItems: 'center', justifyContent: 'center',
  },
  addBtn: {
    width: 100, height: 100, borderRadius: RADIUS.input,
    borderWidth: 1, borderColor: COLORS.border, borderStyle: 'dashed',
    alignItems: 'center', justifyContent: 'center',
    backgroundColor: COLORS.surface,
  },
  addText: { fontSize: 11, color: COLORS.textMuted, marginTop: 2 },
  saveBtn: {
    backgroundColor: COLORS.primary,
    borderRadius: RADIUS.pill, paddingVertical: 16,
    alignItems: 'center', marginTop: SPACING.xl,
  },
  saveText: { color: '#fff', fontSize: 16, fontWeight: '600' },
});
