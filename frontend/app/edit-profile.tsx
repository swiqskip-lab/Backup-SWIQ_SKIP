import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  Image,
  Alert,
  ScrollView,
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

export default function EditProfile() {
  const { user, token } = useAuth();
  const router = useRouter();
  const [name, setName] = useState(user?.name || '');
  const [phone, setPhone] = useState((user as any)?.phone || '');
  const [address, setAddress] = useState((user as any)?.address || '');
  const [photo, setPhoto] = useState((user as any)?.photo || '');
  const [saving, setSaving] = useState(false);

  const pickImage = async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Permission needed', 'Enable photo library access in settings.');
      return;
    }
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      quality: 0.6,
      base64: true,
      allowsEditing: true,
      aspect: [1, 1],
    });
    if (!res.canceled && res.assets[0]) {
      const asset = res.assets[0];
      if (asset.base64) {
        setPhoto(`data:image/jpeg;base64,${asset.base64}`);
      }
    }
  };

  const save = async () => {
    setSaving(true);
    try {
      await apiRequest('/auth/me', {
        method: 'PUT',
        body: JSON.stringify({ name, phone, address, photo }),
      }, token);
      Alert.alert('Saved', 'Profile updated');
      router.back();
    } catch (e: any) {
      Alert.alert('Error', e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
          <View style={styles.headerRow}>
            <TouchableOpacity testID="edit-profile-back" onPress={() => router.back()}>
              <Ionicons name="arrow-back" size={22} color={COLORS.primary} />
            </TouchableOpacity>
            <Text style={styles.title}>Edit profile</Text>
            <View style={{ width: 22 }} />
          </View>

          <TouchableOpacity testID="edit-profile-photo-btn" onPress={pickImage} style={styles.avatarWrap}>
            {photo ? (
              <Image source={{ uri: photo }} style={styles.avatar} />
            ) : (
              <View style={styles.avatarPlaceholder}>
                <Ionicons name="camera" size={28} color={COLORS.textMuted} />
              </View>
            )}
            <View style={styles.avatarEdit}>
              <Ionicons name="pencil" size={14} color="#fff" />
            </View>
          </TouchableOpacity>

          <Text style={styles.label}>FULL NAME</Text>
          <TextInput testID="edit-profile-name" value={name} onChangeText={setName} style={styles.input} placeholderTextColor={COLORS.textMuted} />

          <Text style={styles.label}>PHONE</Text>
          <TextInput testID="edit-profile-phone" value={phone} onChangeText={setPhone} style={styles.input} placeholder="+1 555 1234" placeholderTextColor={COLORS.textMuted} keyboardType="phone-pad" />

          <Text style={styles.label}>ADDRESS</Text>
          <TextInput testID="edit-profile-address" value={address} onChangeText={setAddress} style={[styles.input, { minHeight: 80 }]} placeholder="Street, city, postal" placeholderTextColor={COLORS.textMuted} multiline />

          <TouchableOpacity
            testID="edit-profile-save"
            style={[styles.saveBtn, saving && { opacity: 0.6 }]}
            onPress={save}
            disabled={saving}
          >
            {saving ? <ActivityIndicator color="#fff" /> : <Text style={styles.saveText}>Save changes</Text>}
          </TouchableOpacity>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.background },
  container: { padding: SPACING.lg, gap: SPACING.md, paddingBottom: SPACING.xl * 2 },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { fontSize: 18, fontWeight: '600', color: COLORS.primary },
  avatarWrap: { alignSelf: 'center', marginVertical: SPACING.lg, position: 'relative' },
  avatar: { width: 120, height: 120, borderRadius: 60 },
  avatarPlaceholder: {
    width: 120, height: 120, borderRadius: 60,
    backgroundColor: COLORS.surfaceMuted,
    alignItems: 'center', justifyContent: 'center',
    borderWidth: 1, borderColor: COLORS.border, borderStyle: 'dashed',
  },
  avatarEdit: {
    position: 'absolute', bottom: 6, right: 6,
    width: 32, height: 32, borderRadius: 16,
    backgroundColor: COLORS.primary,
    alignItems: 'center', justifyContent: 'center',
    borderWidth: 2, borderColor: COLORS.background,
  },
  label: { fontSize: 11, letterSpacing: 1.5, color: COLORS.textMuted, fontWeight: '700', marginTop: SPACING.sm },
  input: {
    borderWidth: 1, borderColor: COLORS.border, borderRadius: RADIUS.input,
    padding: SPACING.md, fontSize: 16, color: COLORS.textMain,
    backgroundColor: COLORS.surface,
  },
  saveBtn: {
    backgroundColor: COLORS.primary,
    borderRadius: RADIUS.pill, paddingVertical: 16,
    alignItems: 'center', marginTop: SPACING.lg,
  },
  saveText: { color: '#fff', fontSize: 16, fontWeight: '600' },
});
