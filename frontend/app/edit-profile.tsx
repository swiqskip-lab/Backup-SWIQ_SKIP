import React, { useEffect, useState } from 'react';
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
  Modal,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { apiRequest, useAuth } from '../auth';
import { COLORS, SPACING, RADIUS } from '../theme';
import TimePickerField from '../components/TimePickerField';

const CATEGORIES_FALLBACK = ['clinic', 'salon', 'generic'];

export default function EditProfile() {
  const { user, token } = useAuth();
  const router = useRouter();

  // Personal
  const [name, setName] = useState(user?.name || '');
  const [phone, setPhone] = useState((user as any)?.phone || '');
  const [address, setAddress] = useState((user as any)?.address || '');
  const [photo, setPhoto] = useState((user as any)?.photo || '');
  const [saving, setSaving] = useState(false);

  // Provider (staff/admin only)
  const isStaff = user?.role === 'staff' || user?.role === 'admin';
  const isAdmin = user?.role === 'admin';
  const [services, setServices] = useState<any[]>([]);
  const [selectedSvc, setSelectedSvc] = useState<string | null>(null);
  const [svc, setSvc] = useState<any | null>(null);
  const [loadingSvc, setLoadingSvc] = useState(isStaff);
  const [categories, setCategories] = useState<Array<{ slug: string; label: string; icon: string }>>(CATEGORIES_FALLBACK.map((s) => ({ slug: s, label: s.charAt(0).toUpperCase() + s.slice(1), icon: 'apps-outline' })));

  // Password
  const [pwdModal, setPwdModal] = useState(false);
  const [curPwd, setCurPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [pwdSaving, setPwdSaving] = useState(false);

  // Date-specific availability override (within next 30 days)
  const [selectedOverrideDate, setSelectedOverrideDate] = useState<string | null>(null);

  useEffect(() => {
    // Load categories for any staff/admin using this page
    (async () => {
      try {
        const cats = await apiRequest('/categories', { method: 'GET' }, token);
        if (Array.isArray(cats) && cats.length > 0) setCategories(cats);
      } catch {}
    })();
  }, [token]);

  useEffect(() => {
    if (!isStaff) return;
    (async () => {
      try {
        const all = await apiRequest('/services', { method: 'GET' }, token);
        setServices(all);
        const initId = user?.service_id || all[0]?.service_id;
        if (initId) {
          setSelectedSvc(initId);
          const s = await apiRequest(`/services/${initId}`, { method: 'GET' }, token);
          setSvc(s);
        }
      } finally {
        setLoadingSvc(false);
      }
    })();
  }, [token, user?.service_id, isStaff]);

  const switchService = async (id: string) => {
    setSelectedSvc(id);
    setLoadingSvc(true);
    try {
      const s = await apiRequest(`/services/${id}`, { method: 'GET' }, token);
      setSvc(s);
    } finally {
      setLoadingSvc(false);
    }
  };

  const updateSvc = (patch: any) => setSvc((prev: any) => ({ ...prev, ...patch }));

  const pickPersonalPhoto = async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) { Alert.alert('Permission needed'); return; }
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      quality: 0.6, base64: true, allowsEditing: true, aspect: [1, 1],
    });
    if (!res.canceled && res.assets[0]?.base64) {
      setPhoto(`data:image/jpeg;base64,${res.assets[0].base64}`);
    }
  };

  const pickGalleryPhotos = async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) { Alert.alert('Permission needed'); return; }
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      quality: 0.5, base64: true, allowsMultipleSelection: true, selectionLimit: 6,
    });
    if (!res.canceled && res.assets?.length) {
      const added = res.assets.filter((a: any) => a.base64).map((a: any) => `data:image/jpeg;base64,${a.base64}`);
      updateSvc({ gallery: [...(svc.gallery || []), ...added] });
    }
  };

  const removeGalleryPhoto = (idx: number) => {
    const next = [...(svc.gallery || [])];
    next.splice(idx, 1);
    updateSvc({ gallery: next });
  };

  const saveAll = async () => {
    setSaving(true);
    try {
      // 1) Personal
      await apiRequest('/auth/me', {
        method: 'PUT',
        body: JSON.stringify({ name, phone, address, photo }),
      }, token);

      // 2) Provider (if staff/admin)
      if (isStaff && svc && selectedSvc) {
        await apiRequest(`/services/${selectedSvc}/availability`, {
          method: 'POST',
          body: JSON.stringify({
            provider_email: svc.provider_email || '',
            map_url: svc.map_url || '',
            gallery: svc.gallery || [],
            description: svc.description || '',
            category: svc.category,
            name: svc.name,
            provider_name: svc.provider_name,
            location: svc.location || '',
            working_hours_start: svc.working_hours_start || '09:00',
            working_hours_end: svc.working_hours_end || '18:00',
            slot_minutes: svc.slot_minutes || 15,
            shifts: svc.shifts || [],
            date_shift_overrides: svc.date_shift_overrides || {},
          }),
        }, token);
      }
      Alert.alert('Saved', 'Profile updated');
      router.back();
    } catch (e: any) {
      Alert.alert('Error', e.message);
    } finally {
      setSaving(false);
    }
  };

  const changePassword = async () => {
    if (!curPwd || newPwd.length < 6) {
      Alert.alert('Error', 'New password must be at least 6 characters');
      return;
    }
    setPwdSaving(true);
    try {
      await apiRequest('/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ current_password: curPwd, new_password: newPwd }),
      }, token);
      setPwdModal(false);
      setCurPwd(''); setNewPwd('');
      Alert.alert('Done', 'Password changed');
    } catch (e: any) {
      Alert.alert('Error', e.message);
    } finally {
      setPwdSaving(false);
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

          {/* PERSONAL SECTION */}
          <Text style={styles.section}>PERSONAL</Text>

          <TouchableOpacity testID="edit-profile-photo-btn" onPress={pickPersonalPhoto} style={styles.avatarWrap}>
            {photo ? (
              <Image source={{ uri: photo }} style={styles.avatar} />
            ) : (
              <View style={styles.avatarPlaceholder}>
                <Ionicons name="camera" size={28} color={COLORS.textMuted} />
              </View>
            )}
            <View style={styles.avatarEdit}><Ionicons name="pencil" size={14} color="#fff" /></View>
          </TouchableOpacity>

          <Text style={styles.label}>FULL NAME</Text>
          <TextInput testID="edit-profile-name" value={name} onChangeText={setName} style={styles.input} placeholderTextColor={COLORS.textMuted} />
          <Text style={styles.label}>PHONE</Text>
          <TextInput testID="edit-profile-phone" value={phone} onChangeText={setPhone} style={styles.input} placeholder="+1 555 1234" placeholderTextColor={COLORS.textMuted} keyboardType="phone-pad" />
          <Text style={styles.label}>ADDRESS</Text>
          <TextInput testID="edit-profile-address" value={address} onChangeText={setAddress} style={[styles.input, { minHeight: 70 }]} placeholder="Street, city, postal" placeholderTextColor={COLORS.textMuted} multiline />

          <TouchableOpacity testID="edit-profile-change-password-btn" style={styles.pwdRow} onPress={() => setPwdModal(true)}>
            <Ionicons name="key-outline" size={18} color={COLORS.primary} />
            <Text style={styles.pwdText}>Change password</Text>
            <Ionicons name="chevron-forward" size={16} color={COLORS.textMuted} />
          </TouchableOpacity>

          {/* PROVIDER SECTION (staff/admin) */}
          {isStaff && svc ? (
            <>
              <Text style={styles.section}>PROVIDER PROFILE</Text>
              <Text style={styles.hint}>Info below is shown to customers who view your service.</Text>

              {isAdmin && (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, marginTop: 6 }}>
                  {services.map((s) => (
                    <TouchableOpacity
                      key={s.service_id}
                      testID={`edit-profile-svc-${s.service_id}`}
                      onPress={() => switchService(s.service_id)}
                      style={[styles.svcPill, selectedSvc === s.service_id && styles.svcPillActive]}
                    >
                      <Text style={[styles.svcPillText, selectedSvc === s.service_id && { color: '#fff' }]}>{s.name}</Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              )}

              {loadingSvc ? <ActivityIndicator color={COLORS.primary} style={{ marginTop: 16 }} /> : (
              <>
                {svc.client_code ? (
                  <View style={styles.qrBox}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.codeHint}>PROVIDER CODE</Text>
                      <Text style={styles.codeText} testID="edit-profile-provider-code">{svc.client_code}</Text>
                      <Text style={styles.codeHint2}>Auto-generated · share to get booked faster</Text>
                    </View>
                    <Image
                      testID="edit-profile-provider-qr"
                      source={{ uri: `https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(svc.client_code)}` }}
                      style={styles.qr}
                    />
                  </View>
                ) : null}

                <Text style={styles.label}>BUSINESS NAME</Text>
                <TextInput testID="edit-profile-svc-name" value={svc.name || ''} onChangeText={(t) => updateSvc({ name: t })} style={styles.input} />

                <Text style={styles.label}>PROVIDER NAME</Text>
                <TextInput testID="edit-profile-provider-name" value={svc.provider_name || ''} onChangeText={(t) => updateSvc({ provider_name: t })} style={styles.input} />

                <Text style={styles.label}>CATEGORY</Text>
                <View style={styles.catRow}>
                  {categories.map((c) => (
                    <TouchableOpacity
                      key={c.slug}
                      testID={`edit-profile-cat-${c.slug}`}
                      onPress={() => updateSvc({ category: c.slug })}
                      style={[styles.catPill, svc.category === c.slug && styles.catPillActive]}
                    >
                      <Text style={[styles.catPillText, svc.category === c.slug && { color: '#fff' }]}>{c.label}</Text>
                    </TouchableOpacity>
                  ))}
                </View>

                <Text style={styles.label}>DESCRIPTION</Text>
                <TextInput testID="edit-profile-desc" value={svc.description || ''} onChangeText={(t) => updateSvc({ description: t })} style={[styles.input, { minHeight: 80 }]} multiline placeholder="Tell customers what you offer" placeholderTextColor={COLORS.textMuted} />

                <Text style={styles.label}>CONTACT EMAIL</Text>
                <TextInput testID="edit-profile-svc-email" value={svc.provider_email || ''} onChangeText={(t) => updateSvc({ provider_email: t })} style={styles.input} placeholder="hello@yourclinic.com" placeholderTextColor={COLORS.textMuted} autoCapitalize="none" keyboardType="email-address" />

                <Text style={styles.label}>LOCATION (TEXT)</Text>
                <TextInput testID="edit-profile-location" value={svc.location || ''} onChangeText={(t) => updateSvc({ location: t })} style={styles.input} placeholder="Downtown · 12 Market St" placeholderTextColor={COLORS.textMuted} />

                <Text style={styles.label}>GOOGLE MAPS URL</Text>
                <TextInput testID="edit-profile-map" value={svc.map_url || ''} onChangeText={(t) => updateSvc({ map_url: t })} style={styles.input} placeholder="https://maps.google.com/?q=Your+Address" placeholderTextColor={COLORS.textMuted} autoCapitalize="none" />

                <Text style={styles.label}>DAILY SHIFTS</Text>
                <Text style={styles.hint}>Define up to 4 shifts per day (e.g. Morning, Afternoon, Evening, Night). Customers will only see time slots inside enabled shifts. Leave all shifts OFF to fall back to the single "Working hours" window below.</Text>
                {(() => {
                  const defaults = [
                    { label: 'Morning', start: '09:00', end: '12:00' },
                    { label: 'Afternoon', start: '14:00', end: '17:00' },
                    { label: 'Evening', start: '18:00', end: '20:00' },
                    { label: 'Night', start: '21:00', end: '23:00' },
                  ];
                  const current = (svc.shifts && svc.shifts.length) ? svc.shifts : defaults.map((d) => ({ ...d, enabled: false }));
                  // Pad to 4 entries
                  while (current.length < 4) current.push({ ...defaults[current.length], enabled: false });
                  const updateShift = (i: number, patch: any) => {
                    const next = [...current];
                    next[i] = { ...next[i], ...patch };
                    updateSvc({ shifts: next });
                  };
                  return current.slice(0, 4).map((sh: any, i: number) => (
                    <View key={i} style={styles.shiftCard} testID={`edit-profile-shift-${i}`}>
                      <View style={styles.shiftHead}>
                        <View style={styles.shiftLabelWrap}>
                          <Text style={styles.shiftTitle}>{sh.label || defaults[i].label}</Text>
                          <Text style={styles.shiftSub}>{sh.enabled ? 'Enabled' : 'Off'}</Text>
                        </View>
                        <TouchableOpacity
                          testID={`edit-profile-shift-${i}-toggle`}
                          onPress={() => updateShift(i, { enabled: !sh.enabled })}
                          style={[styles.toggleBtn, sh.enabled && styles.toggleBtnOn]}
                        >
                          <View style={[styles.toggleDot, sh.enabled && styles.toggleDotOn]} />
                        </TouchableOpacity>
                      </View>
                      {sh.enabled ? (
                        <>
                          <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
                            <View style={{ flex: 1 }}>
                              <TimePickerField label="START" value={sh.start || defaults[i].start} onChange={(t) => updateShift(i, { start: t })} testID={`edit-profile-shift-${i}-start`} />
                            </View>
                            <View style={{ flex: 1 }}>
                              <TimePickerField label="END" value={sh.end || defaults[i].end} onChange={(t) => updateShift(i, { end: t })} testID={`edit-profile-shift-${i}-end`} />
                            </View>
                          </View>
                          <View style={{ flexDirection: 'row', gap: 8, marginTop: 6, alignItems: 'center' }}>
                            <Text style={styles.miniLabel}>SLOT MINUTES (per person)</Text>
                            <TextInput
                              testID={`edit-profile-shift-${i}-slotmin`}
                              value={String(sh.slot_minutes || '')}
                              onChangeText={(t) => {
                                const n = parseInt(t);
                                updateShift(i, { slot_minutes: isNaN(n) ? undefined : n });
                              }}
                              placeholder="default"
                              keyboardType="numeric"
                              placeholderTextColor={COLORS.textMuted}
                              style={[styles.input, { width: 80, textAlign: 'center' }]}
                            />
                          </View>
                        </>
                      ) : null}
                    </View>
                  ));
                })()}

                <Text style={styles.label}>DATE-SPECIFIC AVAILABILITY (Next 30 days)</Text>
                <Text style={styles.hint}>
                  Pick any date in the next 30 days to override the 4 daily shifts just for that day.
                  Days without an override use your general daily shifts above.
                </Text>
                {(() => {
                  const overrides: Record<string, any[]> = svc.date_shift_overrides || {};
                  const genericShifts = (svc.shifts && svc.shifts.length) ? svc.shifts : [];
                  const defaults = [
                    { label: 'Morning', start: '09:00', end: '12:00' },
                    { label: 'Afternoon', start: '14:00', end: '17:00' },
                    { label: 'Evening', start: '18:00', end: '20:00' },
                    { label: 'Night', start: '21:00', end: '23:00' },
                  ];
                  // Build next 30 days
                  const today = new Date();
                  today.setHours(0, 0, 0, 0);
                  const days = Array.from({ length: 30 }, (_, i) => {
                    const d = new Date(today);
                    d.setDate(today.getDate() + i);
                    const iso = d.toISOString().split('T')[0];
                    return {
                      iso,
                      dow: d.toLocaleDateString(undefined, { weekday: 'short' }),
                      day: d.getDate(),
                      month: d.toLocaleDateString(undefined, { month: 'short' }),
                      isToday: i === 0,
                    };
                  });

                  const setOverrideShifts = (date: string, shifts: any[]) => {
                    const next = { ...(svc.date_shift_overrides || {}) };
                    next[date] = shifts;
                    updateSvc({ date_shift_overrides: next });
                  };
                  const resetOverride = (date: string) => {
                    const next = { ...(svc.date_shift_overrides || {}) };
                    delete next[date];
                    updateSvc({ date_shift_overrides: next });
                    setSelectedOverrideDate(null);
                  };
                  const selectDate = (date: string) => {
                    setSelectedOverrideDate(date);
                    // Seed the override with current generic shifts (or defaults) if not set yet
                    if (!overrides[date]) {
                      const seed = (genericShifts.length ? genericShifts : defaults.map((d) => ({ ...d, enabled: false })))
                        .slice(0, 4)
                        .map((s: any) => ({ ...s }));
                      while (seed.length < 4) seed.push({ ...defaults[seed.length], enabled: false });
                      setOverrideShifts(date, seed);
                    }
                  };

                  const activeDate = selectedOverrideDate;
                  const activeShifts = activeDate && overrides[activeDate]
                    ? overrides[activeDate]
                    : null;

                  const updateOverrideShift = (i: number, patch: any) => {
                    if (!activeDate || !activeShifts) return;
                    const next = [...activeShifts];
                    next[i] = { ...next[i], ...patch };
                    setOverrideShifts(activeDate, next);
                  };

                  const prettyDate = (iso: string) => {
                    try {
                      const d = new Date(iso + 'T00:00:00');
                      return d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short' });
                    } catch { return iso; }
                  };

                  return (
                    <>
                      <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        contentContainerStyle={styles.dateStrip}
                        testID="edit-profile-date-strip"
                      >
                        {days.map((d) => {
                          const hasOverride = !!overrides[d.iso] && overrides[d.iso].length > 0;
                          const isSelected = selectedOverrideDate === d.iso;
                          return (
                            <TouchableOpacity
                              key={d.iso}
                              testID={`edit-profile-date-chip-${d.iso}`}
                              onPress={() => selectDate(d.iso)}
                              style={[
                                styles.dateChip,
                                isSelected && styles.dateChipActive,
                                hasOverride && !isSelected && styles.dateChipOverride,
                              ]}
                            >
                              <Text style={[styles.dateChipDow, isSelected && { color: '#fff' }]}>
                                {d.isToday ? 'TODAY' : d.dow.toUpperCase()}
                              </Text>
                              <Text style={[styles.dateChipDay, isSelected && { color: '#fff' }]}>
                                {d.day}
                              </Text>
                              <Text style={[styles.dateChipMonth, isSelected && { color: '#fff' }]}>
                                {d.month}
                              </Text>
                              {hasOverride ? <View style={[styles.dateChipDot, isSelected && { backgroundColor: '#fff' }]} /> : null}
                            </TouchableOpacity>
                          );
                        })}
                      </ScrollView>

                      {activeDate && activeShifts ? (
                        <View style={styles.overrideBox} testID="edit-profile-override-panel">
                          <View style={styles.overrideHead}>
                            <View style={{ flex: 1 }}>
                              <Text style={styles.overrideTitle}>Overrides for {prettyDate(activeDate)}</Text>
                              <Text style={styles.hint}>Customers booking this date will see ONLY the enabled shifts below.</Text>
                            </View>
                            <TouchableOpacity
                              testID="edit-profile-override-reset"
                              onPress={() => resetOverride(activeDate)}
                              style={styles.resetBtn}
                            >
                              <Ionicons name="refresh" size={14} color={COLORS.primary} />
                              <Text style={styles.resetBtnText}>Reset to default</Text>
                            </TouchableOpacity>
                          </View>

                          {activeShifts.slice(0, 4).map((sh: any, i: number) => (
                            <View key={i} style={styles.shiftCard} testID={`edit-profile-override-shift-${i}`}>
                              <View style={styles.shiftHead}>
                                <View style={styles.shiftLabelWrap}>
                                  <Text style={styles.shiftTitle}>{sh.label || defaults[i].label}</Text>
                                  <Text style={styles.shiftSub}>{sh.enabled ? 'Enabled' : 'Off'}</Text>
                                </View>
                                <TouchableOpacity
                                  testID={`edit-profile-override-shift-${i}-toggle`}
                                  onPress={() => updateOverrideShift(i, { enabled: !sh.enabled })}
                                  style={[styles.toggleBtn, sh.enabled && styles.toggleBtnOn]}
                                >
                                  <View style={[styles.toggleDot, sh.enabled && styles.toggleDotOn]} />
                                </TouchableOpacity>
                              </View>
                              {sh.enabled ? (
                                <>
                                  <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
                                    <View style={{ flex: 1 }}>
                                      <TimePickerField label="START" value={sh.start || defaults[i].start} onChange={(t) => updateOverrideShift(i, { start: t })} testID={`edit-profile-override-shift-${i}-start`} />
                                    </View>
                                    <View style={{ flex: 1 }}>
                                      <TimePickerField label="END" value={sh.end || defaults[i].end} onChange={(t) => updateOverrideShift(i, { end: t })} testID={`edit-profile-override-shift-${i}-end`} />
                                    </View>
                                  </View>
                                  <View style={{ flexDirection: 'row', gap: 8, marginTop: 6, alignItems: 'center' }}>
                                    <Text style={styles.miniLabel}>SLOT MINUTES (per person)</Text>
                                    <TextInput
                                      testID={`edit-profile-override-shift-${i}-slotmin`}
                                      value={String(sh.slot_minutes || '')}
                                      onChangeText={(t) => {
                                        const n = parseInt(t);
                                        updateOverrideShift(i, { slot_minutes: isNaN(n) ? undefined : n });
                                      }}
                                      placeholder="default"
                                      keyboardType="numeric"
                                      placeholderTextColor={COLORS.textMuted}
                                      style={[styles.input, { width: 80, textAlign: 'center' }]}
                                    />
                                  </View>
                                </>
                              ) : null}
                            </View>
                          ))}
                        </View>
                      ) : (
                        <View style={styles.overrideEmpty}>
                          <Ionicons name="calendar-outline" size={20} color={COLORS.textMuted} />
                          <Text style={styles.overrideEmptyText}>Tap any date above to customise its shifts.</Text>
                        </View>
                      )}
                    </>
                  );
                })()}

                <Text style={styles.label}>FALLBACK WORKING HOURS (if no shifts)</Text>
                <View style={{ flexDirection: 'row', gap: 8, marginTop: 4, alignItems: 'flex-end' }}>
                  <View style={{ flex: 1 }}>
                    <TimePickerField
                      testID="edit-profile-hours-start"
                      label="START"
                      value={svc.working_hours_start || '09:00'}
                      onChange={(t) => updateSvc({ working_hours_start: t })}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <TimePickerField
                      testID="edit-profile-hours-end"
                      label="END"
                      value={svc.working_hours_end || '18:00'}
                      onChange={(t) => updateSvc({ working_hours_end: t })}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.miniLabel}>SLOT MIN</Text>
                    <TextInput
                      testID="edit-profile-slot-min"
                      value={String(svc.slot_minutes || 15)}
                      onChangeText={(t) => updateSvc({ slot_minutes: parseInt(t) || 15 })}
                      style={styles.input}
                      placeholder="15"
                      keyboardType="numeric"
                      placeholderTextColor={COLORS.textMuted}
                    />
                  </View>
                </View>

                <Text style={styles.label}>GALLERY PHOTOS</Text>
                <View style={styles.galleryWrap}>
                  {(svc.gallery || []).map((g: string, i: number) => (
                    <View key={i} style={styles.thumbWrap}>
                      <Image source={{ uri: g }} style={styles.thumb} />
                      <TouchableOpacity testID={`edit-profile-photo-remove-${i}`} style={styles.removeBtn} onPress={() => removeGalleryPhoto(i)}>
                        <Ionicons name="close" size={14} color="#fff" />
                      </TouchableOpacity>
                    </View>
                  ))}
                  <TouchableOpacity testID="edit-profile-add-gallery" onPress={pickGalleryPhotos} style={styles.addBtn}>
                    <Ionicons name="add" size={32} color={COLORS.textMuted} />
                    <Text style={styles.addText}>Add photos</Text>
                  </TouchableOpacity>
                </View>
              </>
              )}
            </>
          ) : null}

          <TouchableOpacity testID="edit-profile-save" style={[styles.saveBtn, saving && { opacity: 0.6 }]} onPress={saveAll} disabled={saving}>
            {saving ? <ActivityIndicator color="#fff" /> : <Text style={styles.saveText}>Save all changes</Text>}
          </TouchableOpacity>
        </ScrollView>
      </KeyboardAvoidingView>

      <Modal visible={pwdModal} transparent animationType="slide" onRequestClose={() => setPwdModal(false)}>
        <KeyboardAvoidingView style={styles.modalRoot} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
          <TouchableOpacity style={styles.backdrop} onPress={() => setPwdModal(false)} />
          <View style={styles.modalCard}>
            <View style={styles.modalHandle} />
            <Text style={styles.modalTitle}>Change password</Text>
            <TextInput testID="pwd-current" value={curPwd} onChangeText={setCurPwd} secureTextEntry style={styles.input} placeholder="Current password" placeholderTextColor={COLORS.textMuted} />
            <TextInput testID="pwd-new" value={newPwd} onChangeText={setNewPwd} secureTextEntry style={styles.input} placeholder="New password (6+ chars)" placeholderTextColor={COLORS.textMuted} />
            <TouchableOpacity testID="pwd-save" onPress={changePassword} style={[styles.saveBtn, pwdSaving && { opacity: 0.6 }]} disabled={pwdSaving}>
              {pwdSaving ? <ActivityIndicator color="#fff" /> : <Text style={styles.saveText}>Update password</Text>}
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.background },
  container: { padding: SPACING.lg, gap: SPACING.xs, paddingBottom: SPACING.xl * 2 },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { fontSize: 18, fontWeight: '600', color: COLORS.primary },
  section: { fontSize: 11, letterSpacing: 2, color: COLORS.textMuted, fontWeight: '800', marginTop: SPACING.lg, marginBottom: SPACING.sm },
  hint: { fontSize: 11, color: COLORS.textMuted, fontStyle: 'italic' },
  miniLabel: { fontSize: 9, letterSpacing: 1, color: COLORS.textMuted, fontWeight: '700', marginTop: 4 },
  shiftCard: {
    padding: 12, borderRadius: RADIUS.input,
    backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border, marginBottom: 8,
  },
  shiftHead: { flexDirection: 'row', alignItems: 'center' },
  shiftLabelWrap: { flex: 1 },
  shiftTitle: { fontSize: 14, fontWeight: '700', color: COLORS.primary },
  shiftSub: { fontSize: 10, color: COLORS.textMuted, marginTop: 2, letterSpacing: 1, fontWeight: '700' },
  toggleBtn: {
    width: 42, height: 24, borderRadius: 12,
    backgroundColor: COLORS.surfaceMuted, borderWidth: 1, borderColor: COLORS.border,
    padding: 2, justifyContent: 'center',
  },
  toggleBtnOn: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  toggleDot: { width: 18, height: 18, borderRadius: 9, backgroundColor: '#fff', alignSelf: 'flex-start' },
  toggleDotOn: { alignSelf: 'flex-end' },
  avatarWrap: { alignSelf: 'center', marginVertical: SPACING.md, position: 'relative' },
  avatar: { width: 110, height: 110, borderRadius: 55 },
  avatarPlaceholder: { width: 110, height: 110, borderRadius: 55, backgroundColor: COLORS.surfaceMuted, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: COLORS.border, borderStyle: 'dashed' },
  avatarEdit: { position: 'absolute', bottom: 4, right: 4, width: 28, height: 28, borderRadius: 14, backgroundColor: COLORS.primary, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: COLORS.background },
  label: { fontSize: 11, letterSpacing: 1.5, color: COLORS.textMuted, fontWeight: '700', marginTop: SPACING.md },
  input: { borderWidth: 1, borderColor: COLORS.border, borderRadius: RADIUS.input, padding: SPACING.md, fontSize: 15, color: COLORS.textMain, backgroundColor: COLORS.surface, textAlignVertical: 'top', marginTop: 6 },
  pwdRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, padding: SPACING.md, backgroundColor: COLORS.surfaceMuted, borderRadius: RADIUS.input, marginTop: SPACING.md },
  pwdText: { flex: 1, fontSize: 14, fontWeight: '500', color: COLORS.primary },
  svcPill: { paddingHorizontal: SPACING.md, paddingVertical: 8, borderRadius: RADIUS.pill, backgroundColor: COLORS.surfaceMuted },
  svcPillActive: { backgroundColor: COLORS.primary },
  svcPillText: { color: COLORS.textMain, fontSize: 13 },
  qrBox: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md, backgroundColor: COLORS.surfaceMuted, padding: SPACING.md, borderRadius: RADIUS.input, marginTop: SPACING.sm },
  codeHint: { fontSize: 10, color: COLORS.textMuted, letterSpacing: 1.5, fontWeight: '700' },
  codeHint2: { fontSize: 11, color: COLORS.textMuted, marginTop: 2 },
  codeText: { fontSize: 22, fontWeight: '800', color: COLORS.primary, letterSpacing: 2, marginTop: 2 },
  qr: { width: 72, height: 72, backgroundColor: '#fff', borderRadius: 6 },
  catRow: { flexDirection: 'row', gap: 8, marginTop: 6 },
  catPill: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: RADIUS.pill, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.surface },
  catPillActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  catPillText: { color: COLORS.textMuted, textTransform: 'capitalize', fontSize: 13, fontWeight: '500' },
  galleryWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
  thumbWrap: { position: 'relative' },
  thumb: { width: 100, height: 100, borderRadius: RADIUS.input, backgroundColor: COLORS.surfaceMuted },
  removeBtn: { position: 'absolute', top: 4, right: 4, width: 22, height: 22, borderRadius: 11, backgroundColor: COLORS.statusDelayed, alignItems: 'center', justifyContent: 'center' },
  addBtn: { width: 100, height: 100, borderRadius: RADIUS.input, borderWidth: 1, borderColor: COLORS.border, borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.surface },
  addText: { fontSize: 11, color: COLORS.textMuted, marginTop: 2 },
  saveBtn: { backgroundColor: COLORS.primary, borderRadius: RADIUS.pill, paddingVertical: 16, alignItems: 'center', marginTop: SPACING.xl },
  saveText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  modalRoot: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.4)' },
  modalCard: { backgroundColor: COLORS.surface, borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: SPACING.lg, paddingBottom: SPACING.xl, gap: SPACING.sm },
  modalHandle: { width: 40, height: 4, borderRadius: 2, backgroundColor: COLORS.border, alignSelf: 'center', marginBottom: SPACING.sm },
  modalTitle: { fontSize: 20, fontWeight: '600', color: COLORS.primary, marginBottom: SPACING.sm },
  // Date-specific override styles
  dateStrip: { gap: 8, paddingVertical: 8, paddingHorizontal: 2 },
  dateChip: {
    width: 64, paddingVertical: 10, paddingHorizontal: 4,
    borderRadius: RADIUS.input,
    backgroundColor: COLORS.surface,
    borderWidth: 1, borderColor: COLORS.border,
    alignItems: 'center', position: 'relative',
  },
  dateChipActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  dateChipOverride: { borderColor: COLORS.primary, borderWidth: 1.5 },
  dateChipDow: { fontSize: 10, letterSpacing: 1, color: COLORS.textMuted, fontWeight: '700' },
  dateChipDay: { fontSize: 20, fontWeight: '800', color: COLORS.primary, marginTop: 2 },
  dateChipMonth: { fontSize: 10, color: COLORS.textMuted, marginTop: 2, letterSpacing: 1, fontWeight: '700' },
  dateChipDot: {
    position: 'absolute', top: 6, right: 8,
    width: 6, height: 6, borderRadius: 3, backgroundColor: COLORS.primary,
  },
  overrideBox: {
    marginTop: SPACING.sm,
    padding: SPACING.md,
    borderRadius: RADIUS.input,
    backgroundColor: COLORS.surfaceMuted,
    borderWidth: 1, borderColor: COLORS.border,
    gap: SPACING.xs,
  },
  overrideHead: { flexDirection: 'row', alignItems: 'flex-start', gap: SPACING.sm, marginBottom: SPACING.xs },
  overrideTitle: { fontSize: 14, fontWeight: '700', color: COLORS.primary },
  resetBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    paddingHorizontal: 10, paddingVertical: 6,
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.pill,
    borderWidth: 1, borderColor: COLORS.border,
  },
  resetBtnText: { fontSize: 11, color: COLORS.primary, fontWeight: '700' },
  overrideEmpty: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    padding: SPACING.md,
    backgroundColor: COLORS.surfaceMuted,
    borderRadius: RADIUS.input,
    marginTop: SPACING.sm,
  },
  overrideEmptyText: { fontSize: 12, color: COLORS.textMuted, flex: 1 },
});
