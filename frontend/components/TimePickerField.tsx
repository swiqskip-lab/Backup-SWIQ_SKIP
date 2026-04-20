import React, { useMemo, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Modal, ScrollView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, SPACING, RADIUS } from '../theme';
import { to12h, splitTime, composeTime } from '../utils/time';

interface TimePickerFieldProps {
  value: string; // "HH:MM" 24h
  onChange: (v: string) => void;
  label?: string;
  minuteStep?: number; // default 15
  testID?: string;
}

export default function TimePickerField({ value, onChange, label, minuteStep = 15, testID }: TimePickerFieldProps) {
  const [open, setOpen] = useState(false);
  const initial = useMemo(() => splitTime(value), [value]);
  const [h12, setH12] = useState(initial.h12);
  const [min, setMin] = useState(initial.min);
  const [ampm, setAmpm] = useState<'AM' | 'PM'>(initial.ampm);

  const openPicker = () => {
    const s = splitTime(value);
    setH12(s.h12);
    setMin(s.min);
    setAmpm(s.ampm);
    setOpen(true);
  };

  const confirm = () => {
    onChange(composeTime(h12, min, ampm));
    setOpen(false);
  };

  const minutes = useMemo(() => {
    const out: number[] = [];
    for (let m = 0; m < 60; m += minuteStep) out.push(m);
    return out;
  }, [minuteStep]);

  const hours = [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];

  return (
    <>
      <TouchableOpacity testID={testID} style={styles.field} onPress={openPicker} activeOpacity={0.75}>
        <View>
          {label ? <Text style={styles.fieldLabel}>{label}</Text> : null}
          <Text style={styles.fieldValue}>{to12h(value) || '—'}</Text>
        </View>
        <Ionicons name="time-outline" size={20} color={COLORS.accent} />
      </TouchableOpacity>

      <Modal visible={open} transparent animationType="slide" onRequestClose={() => setOpen(false)}>
        <TouchableOpacity activeOpacity={1} style={styles.backdrop} onPress={() => setOpen(false)} />
        <View style={styles.card}>
          <View style={styles.handle} />
          <Text style={styles.title}>{label ? `Pick ${label}` : 'Pick time'}</Text>
          <Text style={styles.preview}>{to12h(composeTime(h12, min, ampm))}</Text>

          <Text style={styles.section}>HOUR</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
            {hours.map((h) => (
              <TouchableOpacity
                key={h}
                onPress={() => setH12(h)}
                style={[styles.chip, h12 === h && styles.chipActive]}
              >
                <Text style={[styles.chipText, h12 === h && styles.chipTextActive]}>{h}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>

          <Text style={styles.section}>MINUTE</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
            {minutes.map((m) => (
              <TouchableOpacity
                key={m}
                onPress={() => setMin(m)}
                style={[styles.chip, min === m && styles.chipActive]}
              >
                <Text style={[styles.chipText, min === m && styles.chipTextActive]}>{String(m).padStart(2, '0')}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>

          <Text style={styles.section}>AM / PM</Text>
          <View style={styles.ampmRow}>
            {(['AM', 'PM'] as const).map((p) => (
              <TouchableOpacity
                key={p}
                onPress={() => setAmpm(p)}
                style={[styles.ampmBtn, ampm === p && styles.ampmBtnActive]}
              >
                <Text style={[styles.ampmText, ampm === p && styles.ampmTextActive]}>{p}</Text>
              </TouchableOpacity>
            ))}
          </View>

          <View style={styles.actions}>
            <TouchableOpacity style={styles.cancel} onPress={() => setOpen(false)}>
              <Text style={styles.cancelText}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.confirm} onPress={confirm}>
              <Text style={styles.confirmText}>Set time</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  field: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    padding: SPACING.md, borderRadius: RADIUS.input,
    borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.surface,
  },
  fieldLabel: { fontSize: 10, letterSpacing: 1.5, color: COLORS.textMuted, fontWeight: '700', marginBottom: 4 },
  fieldValue: { fontSize: 18, fontWeight: '700', color: COLORS.primary, letterSpacing: 0.3 },
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.4)' },
  card: {
    position: 'absolute', left: 0, right: 0, bottom: 0,
    backgroundColor: COLORS.surface, borderTopLeftRadius: 28, borderTopRightRadius: 28,
    padding: SPACING.lg, paddingBottom: SPACING.xl, gap: SPACING.sm,
  },
  handle: { width: 40, height: 4, borderRadius: 2, backgroundColor: COLORS.border, alignSelf: 'center', marginBottom: SPACING.sm },
  title: { fontSize: 18, fontWeight: '600', color: COLORS.primary, textAlign: 'center' },
  preview: {
    fontSize: 32, fontWeight: '800', color: COLORS.accent, textAlign: 'center',
    letterSpacing: 0.5, marginTop: 4, marginBottom: SPACING.sm,
  },
  section: { fontSize: 11, letterSpacing: 1.5, color: COLORS.textMuted, fontWeight: '700', marginTop: SPACING.sm },
  row: { gap: 8, paddingVertical: 4 },
  chip: {
    minWidth: 46, paddingHorizontal: 12, paddingVertical: 10,
    borderRadius: RADIUS.pill, borderWidth: 1, borderColor: COLORS.border,
    backgroundColor: COLORS.surface, alignItems: 'center',
  },
  chipActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  chipText: { fontSize: 14, fontWeight: '600', color: COLORS.primary },
  chipTextActive: { color: '#fff' },
  ampmRow: { flexDirection: 'row', gap: SPACING.sm, marginTop: 4 },
  ampmBtn: {
    flex: 1, paddingVertical: 12, alignItems: 'center',
    borderRadius: RADIUS.pill, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.surface,
  },
  ampmBtnActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  ampmText: { fontSize: 14, fontWeight: '700', color: COLORS.primary, letterSpacing: 1 },
  ampmTextActive: { color: '#fff' },
  actions: { flexDirection: 'row', gap: SPACING.sm, marginTop: SPACING.md },
  cancel: { flex: 1, paddingVertical: 14, alignItems: 'center', borderRadius: RADIUS.pill, backgroundColor: COLORS.surfaceMuted },
  cancelText: { color: COLORS.textMain, fontWeight: '500' },
  confirm: { flex: 2, paddingVertical: 14, alignItems: 'center', borderRadius: RADIUS.pill, backgroundColor: COLORS.primary },
  confirmText: { color: '#fff', fontWeight: '600' },
});
