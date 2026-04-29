import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  Alert,
  ScrollView,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { apiRequest, useAuth } from '../auth';
import { COLORS, SPACING, RADIUS } from '../theme';
import TimePickerField from '../components/TimePickerField';
import { localIso } from '../utils/time';

/**
 * Dedicated Availability screen for clients (staff/admin).
 *
 * Lives at /availability. Loaded from the menu's "Availability (30 days)" entry.
 * Owns ONLY the time/date pieces: date-specific shift overrides for the next
 * 30 days + day-off toggle + per-slot blocks + fallback working hours.
 *
 * The Edit Service & Gallery screen (/edit-profile) no longer owns these
 * fields — they used to share a route which made the menu look like it had
 * two duplicate entries.
 */
export default function Availability() {
  const { user, token } = useAuth();
  const router = useRouter();

  const isStaff = user?.role === 'staff' || user?.role === 'admin';
  const isAdmin = user?.role === 'admin';

  const [services, setServices] = useState<any[]>([]);
  const [selectedSvc, setSelectedSvc] = useState<string | null>(null);
  const [svc, setSvc] = useState<any | null>(null);
  const [loadingSvc, setLoadingSvc] = useState(true);
  const [saving, setSaving] = useState(false);
  const [selectedOverrideDate, setSelectedOverrideDate] = useState<string | null>(null);

  useEffect(() => {
    if (!isStaff) { setLoadingSvc(false); return; }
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
      setSelectedOverrideDate(null);
    } finally {
      setLoadingSvc(false);
    }
  };

  const updateSvc = (patch: any) => setSvc((prev: any) => ({ ...prev, ...patch }));

  const saveAll = async () => {
    if (!svc || !selectedSvc) return;
    setSaving(true);
    try {
      // Send the FULL service payload back so untouched fields (profile,
      // gallery, contact info, etc.) are preserved.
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
          unavailable_dates: svc.unavailable_dates || [],
          unavailable_slots: svc.unavailable_slots || {},
        }),
      }, token);
      Alert.alert('Saved', 'Availability updated');
      router.back();
    } catch (e: any) {
      Alert.alert('Error', e.message);
    } finally {
      setSaving(false);
    }
  };

  if (!isStaff) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={[styles.headerRow, { paddingHorizontal: SPACING.lg, paddingTop: SPACING.lg }]}>
          <TouchableOpacity testID="availability-back" onPress={() => router.back()}>
            <Ionicons name="arrow-back" size={22} color={COLORS.primary} />
          </TouchableOpacity>
          <Text style={styles.title}>Availability</Text>
          <View style={{ width: 22 }} />
        </View>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: SPACING.lg }}>
          <Ionicons name="lock-closed-outline" size={32} color={COLORS.textMuted} />
          <Text style={[styles.hint, { marginTop: 8, textAlign: 'center' }]}>This screen is only for service providers.</Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
          <View style={styles.headerRow}>
            <TouchableOpacity testID="availability-back" onPress={() => router.back()}>
              <Ionicons name="arrow-back" size={22} color={COLORS.primary} />
            </TouchableOpacity>
            <Text style={styles.title}>Availability (30 days)</Text>
            <View style={{ width: 22 }} />
          </View>

          {isAdmin && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, marginTop: 6 }}>
              {services.map((s) => (
                <TouchableOpacity
                  key={s.service_id}
                  testID={`availability-svc-${s.service_id}`}
                  onPress={() => switchService(s.service_id)}
                  style={[styles.svcPill, selectedSvc === s.service_id && styles.svcPillActive]}
                >
                  <Text style={[styles.svcPillText, selectedSvc === s.service_id && { color: '#fff' }]}>{s.name}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          )}

          {loadingSvc || !svc ? (
            <ActivityIndicator color={COLORS.primary} style={{ marginTop: 32 }} />
          ) : (
            <>
              <Text style={styles.label}>DATE-SPECIFIC AVAILABILITY (Next 30 days)</Text>
              <Text style={styles.hint}>
                Tap a date for slot-level control · Long-press to mark the whole day off.
              </Text>
              {(() => {
                const overrides: Record<string, any[]> = svc.date_shift_overrides || {};
                const unavailableDates: string[] = svc.unavailable_dates || [];
                const unavailableSlots: Record<string, string[]> = svc.unavailable_slots || {};
                const defaults = [
                  { label: 'Morning', start: '09:00', end: '12:00' },
                  { label: 'Afternoon', start: '14:00', end: '17:00' },
                  { label: 'Evening', start: '18:00', end: '20:00' },
                  { label: 'Night', start: '21:00', end: '23:00' },
                ];
                const today = new Date();
                today.setHours(0, 0, 0, 0);
                const days = Array.from({ length: 30 }, (_, i) => {
                  const d = new Date(today);
                  d.setDate(today.getDate() + i);
                  const iso = localIso(d);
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
                  const nextSlots = { ...(svc.unavailable_slots || {}) };
                  delete nextSlots[date];
                  updateSvc({ date_shift_overrides: next, unavailable_slots: nextSlots });
                  setSelectedOverrideDate(null);
                };
                const toggleDayOff = (date: string) => {
                  const cur = svc.unavailable_dates || [];
                  const next = cur.includes(date)
                    ? cur.filter((d: string) => d !== date)
                    : [...cur, date];
                  updateSvc({ unavailable_dates: next });
                  if (!cur.includes(date) && selectedOverrideDate === date) {
                    setSelectedOverrideDate(null);
                  }
                };
                const selectDate = (date: string) => {
                  if ((svc.unavailable_dates || []).includes(date)) {
                    setSelectedOverrideDate(date);
                    return;
                  }
                  setSelectedOverrideDate(date);
                  // Only seed an empty (all-OFF) override the FIRST time a date is opened,
                  // so the date doesn't accidentally get persisted with default Morning+Afternoon
                  // shifts when the user just wanted to look at it. The user must explicitly
                  // toggle a shift ON to publish availability for this date.
                  if (!overrides[date]) {
                    const seed = defaults.map((d) => ({ ...d, enabled: false }));
                    setOverrideShifts(date, seed);
                  }
                };

                const activeDate = selectedOverrideDate;
                const isActiveDayOff = activeDate ? unavailableDates.includes(activeDate) : false;
                const activeShifts: any[] | null = activeDate && overrides[activeDate]
                  ? overrides[activeDate]
                  : null;

                const updateOverrideShift = (i: number, patch: any) => {
                  if (!activeDate || !activeShifts) return;
                  const next = [...activeShifts];
                  next[i] = { ...next[i], ...patch };
                  setOverrideShifts(activeDate, next);
                  // Enabling any shift = explicit "I'm available" — auto-remove the
                  // date from unavailable_dates so it doesn't render red OFF for users.
                  if (patch.enabled === true) {
                    const cur = svc.unavailable_dates || [];
                    if (cur.includes(activeDate)) {
                      updateSvc({ unavailable_dates: cur.filter((d: string) => d !== activeDate) });
                    }
                  }
                };

                const prettyDate = (iso: string) => {
                  try {
                    const d = new Date(iso + 'T00:00:00');
                    return d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short' });
                  } catch { return iso; }
                };

                const toMin = (hhmm: string) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };
                const toHHMM = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
                const computeSlots = (dateShifts: any[] | null) => {
                  if (!dateShifts) return [] as Array<{ time: string; shift: string }>;
                  const stepDefault = svc.slot_minutes || 15;
                  const out: Array<{ time: string; shift: string }> = [];
                  for (const sh of dateShifts) {
                    if (!sh.enabled) continue;
                    try {
                      const step = parseInt(sh.slot_minutes) || stepDefault;
                      let cur = toMin(sh.start);
                      const end = toMin(sh.end);
                      while (cur + step <= end) {
                        out.push({ time: toHHMM(cur), shift: sh.label || '' });
                        cur += step;
                      }
                    } catch { /* noop */ }
                  }
                  const seen = new Set<string>();
                  return out
                    .sort((a, b) => a.time.localeCompare(b.time))
                    .filter((s) => (seen.has(s.time) ? false : (seen.add(s.time), true)));
                };
                const activeSlots = activeDate && !isActiveDayOff ? computeSlots(activeShifts) : [];
                const activeBlockedSet = new Set(
                  activeDate ? (unavailableSlots[activeDate] || []) : []
                );
                const toggleSlotBlock = (time: string) => {
                  if (!activeDate) return;
                  const next = { ...(svc.unavailable_slots || {}) };
                  const forDate = new Set(next[activeDate] || []);
                  if (forDate.has(time)) forDate.delete(time); else forDate.add(time);
                  next[activeDate] = Array.from(forDate);
                  if (next[activeDate].length === 0) delete next[activeDate];
                  updateSvc({ unavailable_slots: next });
                };

                const to12h = (hhmm: string) => {
                  try {
                    const [h, m] = hhmm.split(':').map(Number);
                    const ampm = h >= 12 ? 'PM' : 'AM';
                    const h12 = h % 12 === 0 ? 12 : h % 12;
                    return `${h12}:${String(m).padStart(2, '0')} ${ampm}`;
                  } catch { return hhmm; }
                };

                return (
                  <>
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={styles.dateStrip}
                      testID="availability-date-strip"
                    >
                      {days.map((d) => {
                        const hasOverride = !!overrides[d.iso] && overrides[d.iso].length > 0;
                        const dayOff = unavailableDates.includes(d.iso);
                        const hasPartialBlock = ((unavailableSlots[d.iso] || []).length > 0);
                        const isSelected = selectedOverrideDate === d.iso;
                        return (
                          <TouchableOpacity
                            key={d.iso}
                            testID={`availability-date-chip-${d.iso}`}
                            onPress={() => selectDate(d.iso)}
                            onLongPress={() => toggleDayOff(d.iso)}
                            delayLongPress={450}
                            style={[
                              styles.dateChip,
                              isSelected && !dayOff && styles.dateChipActive,
                              hasOverride && !isSelected && !dayOff && styles.dateChipOverride,
                              dayOff && styles.dateChipOff,
                            ]}
                          >
                            <Text style={[
                              styles.dateChipDow,
                              (isSelected && !dayOff) && { color: '#fff' },
                              dayOff && { color: '#fff' },
                            ]}>
                              {d.isToday ? 'TODAY' : d.dow.toUpperCase()}
                            </Text>
                            <Text style={[
                              styles.dateChipDay,
                              (isSelected && !dayOff) && { color: '#fff' },
                              dayOff && { color: '#fff' },
                            ]}>
                              {d.day}
                            </Text>
                            <Text style={[
                              styles.dateChipMonth,
                              (isSelected && !dayOff) && { color: '#fff' },
                              dayOff && { color: '#fff' },
                            ]}>
                              {dayOff ? 'OFF' : d.month}
                            </Text>
                            {hasOverride && !dayOff ? (
                              <View style={[styles.dateChipDot, isSelected && { backgroundColor: '#fff' }]} />
                            ) : null}
                            {hasPartialBlock && !dayOff ? (
                              <View style={[styles.dateChipDot, { right: 20, backgroundColor: COLORS.statusDelayed }, isSelected && { backgroundColor: '#fff' }]} />
                            ) : null}
                          </TouchableOpacity>
                        );
                      })}
                    </ScrollView>

                    {activeDate && isActiveDayOff ? (
                      <View style={styles.overrideBox} testID="availability-override-panel">
                        <View style={styles.overrideHead}>
                          <View style={{ flex: 1 }}>
                            <Text style={styles.overrideTitle}>{prettyDate(activeDate)} is marked OFF</Text>
                            <Text style={styles.hint}>Customers cannot book this day. Long-press the date again, or tap the button, to re-enable.</Text>
                          </View>
                        </View>
                        <TouchableOpacity
                          testID="availability-reopen-day"
                          onPress={() => toggleDayOff(activeDate)}
                          style={styles.reopenBtn}
                        >
                          <Ionicons name="power" size={14} color="#fff" />
                          <Text style={styles.reopenBtnText}>Re-open this day</Text>
                        </TouchableOpacity>
                      </View>
                    ) : activeDate && activeShifts ? (
                      <View style={styles.overrideBox} testID="availability-override-panel">
                        <View style={styles.overrideHead}>
                          <View style={{ flex: 1 }}>
                            <Text style={styles.overrideTitle}>Shifts for {prettyDate(activeDate)}</Text>
                            <Text style={styles.hint}>Toggle the four shifts on/off and fine-tune times.</Text>
                          </View>
                          <TouchableOpacity
                            testID="availability-override-reset"
                            onPress={() => resetOverride(activeDate)}
                            style={styles.resetBtn}
                          >
                            <Ionicons name="refresh" size={14} color={COLORS.primary} />
                            <Text style={styles.resetBtnText}>Reset</Text>
                          </TouchableOpacity>
                        </View>

                        {activeShifts.slice(0, 4).map((sh: any, i: number) => (
                          <View key={i} style={styles.shiftCard} testID={`availability-override-shift-${i}`}>
                            <View style={styles.shiftHead}>
                              <View style={styles.shiftLabelWrap}>
                                <Text style={styles.shiftTitle}>{defaults[i].label}</Text>
                                <Text style={styles.shiftSub}>{sh.enabled ? 'Enabled' : 'Off'}</Text>
                              </View>
                              <TouchableOpacity
                                testID={`availability-override-shift-${i}-toggle`}
                                onPress={() => updateOverrideShift(i, { enabled: !sh.enabled, label: defaults[i].label })}
                                style={[styles.toggleBtn, sh.enabled && styles.toggleBtnOn]}
                              >
                                <View style={[styles.toggleDot, sh.enabled && styles.toggleDotOn]} />
                              </TouchableOpacity>
                            </View>
                            {sh.enabled ? (
                              <>
                                <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
                                  <View style={{ flex: 1 }}>
                                    <TimePickerField label="START" value={sh.start || defaults[i].start} onChange={(t) => updateOverrideShift(i, { start: t })} testID={`availability-override-shift-${i}-start`} />
                                  </View>
                                  <View style={{ flex: 1 }}>
                                    <TimePickerField label="END" value={sh.end || defaults[i].end} onChange={(t) => updateOverrideShift(i, { end: t })} testID={`availability-override-shift-${i}-end`} />
                                  </View>
                                </View>
                                <View style={{ flexDirection: 'row', gap: 8, marginTop: 6, alignItems: 'center' }}>
                                  <Text style={styles.miniLabel}>SLOT MINUTES (per person)</Text>
                                  <TextInput
                                    testID={`availability-override-shift-${i}-slotmin`}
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

                        {activeSlots.length > 0 ? (
                          <View style={{ marginTop: SPACING.sm }} testID="availability-slot-grid">
                            <Text style={styles.miniLabel}>SLOT-LEVEL CONTROL · TAP TO BLOCK</Text>
                            <Text style={styles.hint}>Red slots are hidden from customers. Great for lunch breaks or one-off appointments.</Text>
                            <View style={styles.slotGrid}>
                              {activeSlots.map((s) => {
                                const blocked = activeBlockedSet.has(s.time);
                                return (
                                  <TouchableOpacity
                                    key={s.time}
                                    testID={`availability-slot-${s.time}`}
                                    onPress={() => toggleSlotBlock(s.time)}
                                    style={[styles.slotCell, blocked && styles.slotCellBlocked]}
                                  >
                                    <Text style={[styles.slotCellText, blocked && { color: '#fff' }]}>{to12h(s.time)}</Text>
                                  </TouchableOpacity>
                                );
                              })}
                            </View>
                          </View>
                        ) : (
                          <Text style={[styles.hint, { marginTop: SPACING.sm }]}>Enable at least one shift above to see bookable slots.</Text>
                        )}
                      </View>
                    ) : (
                      <View style={styles.overrideEmpty}>
                        <Ionicons name="calendar-outline" size={20} color={COLORS.textMuted} />
                        <Text style={styles.overrideEmptyText}>Tap any date above to configure its shifts · Long-press to mark it OFF.</Text>
                      </View>
                    )}
                  </>
                );
              })()}

              <Text style={styles.label}>FALLBACK WORKING HOURS (if no shifts)</Text>
              <View style={{ flexDirection: 'row', gap: 8, marginTop: 4, alignItems: 'flex-end' }}>
                <View style={{ flex: 1 }}>
                  <TimePickerField
                    testID="availability-hours-start"
                    label="START"
                    value={svc.working_hours_start || '09:00'}
                    onChange={(t) => updateSvc({ working_hours_start: t })}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <TimePickerField
                    testID="availability-hours-end"
                    label="END"
                    value={svc.working_hours_end || '18:00'}
                    onChange={(t) => updateSvc({ working_hours_end: t })}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.miniLabel}>SLOT MIN</Text>
                  <TextInput
                    testID="availability-slot-min"
                    value={String(svc.slot_minutes || 15)}
                    onChangeText={(t) => updateSvc({ slot_minutes: parseInt(t) || 15 })}
                    style={styles.input}
                    placeholder="15"
                    keyboardType="numeric"
                    placeholderTextColor={COLORS.textMuted}
                  />
                </View>
              </View>

              <TouchableOpacity testID="availability-save" style={[styles.saveBtn, saving && { opacity: 0.6 }]} onPress={saveAll} disabled={saving}>
                {saving ? <ActivityIndicator color="#fff" /> : <Text style={styles.saveText}>Save availability</Text>}
              </TouchableOpacity>
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.background },
  container: { padding: SPACING.lg, gap: SPACING.xs, paddingBottom: SPACING.xl * 2 },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { fontSize: 18, fontWeight: '600', color: COLORS.primary },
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
  label: { fontSize: 11, letterSpacing: 1.5, color: COLORS.textMuted, fontWeight: '700', marginTop: SPACING.md },
  input: { borderWidth: 1, borderColor: COLORS.border, borderRadius: RADIUS.input, padding: SPACING.md, fontSize: 15, color: COLORS.textMain, backgroundColor: COLORS.surface, textAlignVertical: 'top', marginTop: 6 },
  svcPill: { paddingHorizontal: SPACING.md, paddingVertical: 8, borderRadius: RADIUS.pill, backgroundColor: COLORS.surfaceMuted },
  svcPillActive: { backgroundColor: COLORS.primary },
  svcPillText: { color: COLORS.textMain, fontSize: 13 },
  saveBtn: { backgroundColor: COLORS.primary, borderRadius: RADIUS.pill, paddingVertical: 16, alignItems: 'center', marginTop: SPACING.xl },
  saveText: { color: '#fff', fontSize: 16, fontWeight: '600' },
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
  dateChipOff: { backgroundColor: COLORS.statusDelayed, borderColor: COLORS.statusDelayed },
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
  slotGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
  slotCell: {
    paddingHorizontal: 12, paddingVertical: 8,
    borderRadius: RADIUS.pill,
    backgroundColor: COLORS.surface,
    borderWidth: 1, borderColor: COLORS.border,
    minWidth: 82, alignItems: 'center',
  },
  slotCellBlocked: { backgroundColor: COLORS.statusDelayed, borderColor: COLORS.statusDelayed },
  slotCellText: { fontSize: 12, color: COLORS.textMain, fontWeight: '600' },
  reopenBtn: {
    marginTop: SPACING.sm,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    paddingHorizontal: 14, paddingVertical: 10,
    backgroundColor: COLORS.primary,
    borderRadius: RADIUS.pill,
    alignSelf: 'flex-start',
  },
  reopenBtnText: { color: '#fff', fontSize: 12, fontWeight: '700', letterSpacing: 0.5 },
});
