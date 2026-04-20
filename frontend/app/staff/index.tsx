import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  Modal,
  TextInput,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { apiRequest, BACKEND, useAuth } from '../../auth';
import { COLORS, SPACING, RADIUS } from '../../theme';

export default function StaffDashboard() {
  const { user, token } = useAuth();
  const router = useRouter();
  const [services, setServices] = useState<any[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [snap, setSnap] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);
  const [walkInModal, setWalkInModal] = useState(false);
  const [walkInName, setWalkInName] = useState('');
  const [walkInPhone, setWalkInPhone] = useState('');
  const wsRef = useRef<WebSocket | null>(null);

  const loadServices = useCallback(async () => {
    const all = await apiRequest('/services', { method: 'GET' }, token);
    setServices(all);
    // Default selected: user.service_id (for staff) or first service (admin)
    const init = user?.service_id || all[0]?.service_id;
    setSelected(init);
    setLoading(false);
  }, [token, user?.service_id]);

  useEffect(() => {
    loadServices();
  }, [loadServices]);

  useEffect(() => {
    if (!selected) return;
    const wsUrl = BACKEND.replace(/^http/, 'ws') + `/api/ws/queue/${selected}`;
    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;
    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg.type === 'queue_update') setSnap(msg.data);
      } catch {}
    };
    return () => ws.close();
  }, [selected]);

  const callNext = async () => {
    if (!selected) return;
    setWorking(true);
    try {
      await apiRequest(`/services/${selected}/call-next`, { method: 'POST' }, token);
    } catch (e: any) {
      Alert.alert('Error', e.message);
    } finally {
      setWorking(false);
    }
  };

  const toggleStatus = async (s: string) => {
    if (!selected) return;
    setWorking(true);
    try {
      await apiRequest(`/services/${selected}/status`, {
        method: 'POST',
        body: JSON.stringify({ status: s }),
      }, token);
    } catch (e: any) {
      Alert.alert('Error', e.message);
    } finally {
      setWorking(false);
    }
  };

  const completeOrSkip = async (appointmentId: string, action: 'complete' | 'skip') => {
    if (!selected) return;
    try {
      await apiRequest(`/services/${selected}/${action}/${appointmentId}`, { method: 'POST' }, token);
    } catch (e: any) {
      Alert.alert('Error', e.message);
    }
  };

  const addWalkIn = async () => {
    if (!selected || !walkInName.trim()) return;
    try {
      await apiRequest(`/services/${selected}/walk-in`, {
        method: 'POST',
        body: JSON.stringify({ name: walkInName.trim(), phone: walkInPhone.trim() }),
      }, token);
      setWalkInName('');
      setWalkInPhone('');
      setWalkInModal(false);
    } catch (e: any) {
      Alert.alert('Error', e.message);
    }
  };

  const toggleDateUnavailable = async (iso: string) => {
    if (!selected || !service) return;
    const current = service.unavailable_dates || [];
    const next = current.includes(iso) ? current.filter((d: string) => d !== iso) : [...current, iso];
    try {
      const updated = await apiRequest(`/services/${selected}/availability`, {
        method: 'POST',
        body: JSON.stringify({ unavailable_dates: next }),
      }, token);
      // update local list
      setServices((prev) => prev.map((s) => s.service_id === selected ? updated : s));
    } catch (e: any) {
      Alert.alert('Error', e.message);
    }
  };

  const copyCode = async (code: string) => {
    await Clipboard.setStringAsync(code);
    Alert.alert('Copied', `Provider code ${code} copied`);
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.center}><ActivityIndicator size="large" color={COLORS.primary} /></View>
      </SafeAreaView>
    );
  }

  const isAdmin = user?.role === 'admin';
  const service = services.find((s) => s.service_id === selected);
  const nowServing = snap?.now_serving;
  const waiting = (snap?.queue || []).filter((a: any) => a.status === 'waiting');

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.container}>
        <View style={styles.headerRow}>
          <TouchableOpacity testID="staff-back-btn" onPress={() => router.back()}>
            <Ionicons name="arrow-back" size={22} color={COLORS.primary} />
          </TouchableOpacity>
          <Text style={styles.title}>Staff Dashboard</Text>
          <View style={{ width: 22 }} />
        </View>

        {isAdmin && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.svcRow}>
            {services.map((s) => (
              <TouchableOpacity
                key={s.service_id}
                onPress={() => setSelected(s.service_id)}
                style={[styles.svcPill, selected === s.service_id && styles.svcPillActive]}
                testID={`staff-svc-${s.service_id}`}
              >
                <Text style={[styles.svcPillText, selected === s.service_id && styles.svcPillTextActive]}>
                  {s.name}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        )}

        <Text style={styles.serviceName}>{service?.name}</Text>
        <Text style={styles.providerName}>{service?.provider_name}</Text>

        {service?.client_code ? (
          <TouchableOpacity
            testID="staff-provider-code"
            style={styles.codeRow}
            onPress={() => copyCode(service.client_code)}
          >
            <Ionicons name="key" size={14} color={COLORS.accent} />
            <Text style={styles.codeRowText}>{service.client_code}</Text>
            <Text style={styles.codeRowHint}>Tap to copy · share with visitors</Text>
            <Ionicons name="copy-outline" size={14} color={COLORS.textMuted} />
          </TouchableOpacity>
        ) : null}

        <View style={styles.statusSwitcher}>
          {(['running', 'paused', 'closed'] as const).map((s) => (
            <TouchableOpacity
              key={s}
              testID={`staff-status-${s}`}
              onPress={() => toggleStatus(s)}
              disabled={working}
              style={[styles.statusBtn, snap?.status === s && styles.statusBtnActive]}
            >
              <Text style={[styles.statusBtnText, snap?.status === s && styles.statusBtnTextActive]}>
                {s}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        <View style={styles.nowCard}>
          <Text style={styles.nowLabel}>NOW SERVING</Text>
          {nowServing ? (
            <>
              <Text style={styles.nowToken} testID="staff-now-serving-token">#{nowServing.queue_number}</Text>
              <Text style={styles.nowName}>{nowServing.user_name}</Text>
            </>
          ) : (
            <Text style={styles.nowIdle}>— idle —</Text>
          )}
          <View style={styles.nowActions}>
            {nowServing ? (
              <>
                <TouchableOpacity
                  testID="staff-complete-btn"
                  style={[styles.actionBtn, { backgroundColor: COLORS.statusRunning }]}
                  onPress={() => completeOrSkip(nowServing.appointment_id, 'complete')}
                >
                  <Ionicons name="checkmark" size={16} color="#fff" />
                  <Text style={styles.actionText}>Complete</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  testID="staff-skip-btn"
                  style={[styles.actionBtn, { backgroundColor: COLORS.statusPaused }]}
                  onPress={() => completeOrSkip(nowServing.appointment_id, 'skip')}
                >
                  <Ionicons name="play-skip-forward" size={16} color="#fff" />
                  <Text style={styles.actionText}>Skip</Text>
                </TouchableOpacity>
              </>
            ) : null}
            <TouchableOpacity
              testID="staff-call-next-btn"
              style={[styles.actionBtn, { backgroundColor: COLORS.primary, flex: 1 }]}
              onPress={callNext}
              disabled={working || waiting.length === 0}
            >
              <Ionicons name="arrow-forward" size={16} color="#fff" />
              <Text style={styles.actionText}>Call next</Text>
            </TouchableOpacity>
          </View>
        </View>

        <Text style={styles.sectionTitle}>AVAILABILITY · NEXT 30 DAYS</Text>
        <Text style={styles.availHint}>Tap a date to mark it unavailable. Customers won&apos;t be able to book that day.</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
          {Array.from({ length: 30 }).map((_, i) => {
            const d = new Date();
            d.setDate(d.getDate() + i);
            const iso = d.toISOString().slice(0, 10);
            const off = (service?.unavailable_dates || []).includes(iso);
            return (
              <TouchableOpacity
                key={iso}
                testID={`staff-avail-${iso}`}
                onPress={() => toggleDateUnavailable(iso)}
                style={[styles.availCell, off && styles.availCellOff]}
              >
                <Text style={[styles.availDow, off && { color: '#fff' }]}>
                  {d.toLocaleDateString('en', { weekday: 'short' }).toUpperCase()}
                </Text>
                <Text style={[styles.availNum, off && { color: '#fff' }]}>{d.getDate()}</Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        <View style={styles.waitingHeader}>
          <Text style={styles.sectionTitle}>
            WAITING ({waiting.length})
          </Text>
          <TouchableOpacity
            testID="staff-walkin-btn"
            style={styles.walkInBtn}
            onPress={() => setWalkInModal(true)}
          >
            <Ionicons name="person-add-outline" size={14} color={COLORS.primary} />
            <Text style={styles.walkInText}>Add walk-in</Text>
          </TouchableOpacity>
        </View>
        {waiting.length === 0 ? (
          <View style={styles.emptyBox}><Text style={styles.emptyText}>Queue is empty</Text></View>
        ) : (
          waiting.map((a: any, idx: number) => (
            <View key={a.appointment_id} style={styles.waitRow}>
              <View style={styles.posBox}><Text style={styles.posText}>#{idx + 1}</Text></View>
              <View style={{ flex: 1 }}>
                <Text style={styles.waitName}>{a.user_name}</Text>
                <Text style={styles.waitToken}>Token #{a.queue_number}</Text>
              </View>
              <TouchableOpacity
                onPress={() => completeOrSkip(a.appointment_id, 'skip')}
                style={styles.skipSmall}
                testID={`staff-skip-${a.appointment_id}`}
              >
                <Ionicons name="close" size={16} color={COLORS.statusDelayed} />
              </TouchableOpacity>
            </View>
          ))
        )}
      </ScrollView>

      <Modal
        visible={walkInModal}
        animationType="slide"
        transparent
        onRequestClose={() => setWalkInModal(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={styles.modalRoot}
        >
          <TouchableOpacity
            style={styles.modalBackdrop}
            activeOpacity={1}
            onPress={() => setWalkInModal(false)}
          />
          <View style={styles.modalCard}>
            <View style={styles.modalHandle} />
            <Text style={styles.modalTitle}>Add walk-in customer</Text>
            <Text style={styles.modalSub}>
              Manually add someone who isn&apos;t using the app. They&apos;ll get the next token.
            </Text>
            <TextInput
              testID="staff-walkin-name-input"
              autoFocus
              value={walkInName}
              onChangeText={setWalkInName}
              placeholder="Customer name"
              placeholderTextColor={COLORS.textMuted}
              style={styles.modalInput}
            />
            <TextInput
              testID="staff-walkin-phone-input"
              value={walkInPhone}
              onChangeText={setWalkInPhone}
              placeholder="Phone (optional)"
              placeholderTextColor={COLORS.textMuted}
              style={styles.modalInput}
              keyboardType="phone-pad"
              onSubmitEditing={addWalkIn}
            />
            <View style={styles.modalActions}>
              <TouchableOpacity
                style={styles.modalCancel}
                onPress={() => { setWalkInModal(false); setWalkInName(''); }}
              >
                <Text style={styles.modalCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                testID="staff-walkin-submit"
                style={[styles.modalConfirm, !walkInName.trim() && { opacity: 0.5 }]}
                onPress={addWalkIn}
                disabled={!walkInName.trim()}
              >
                <Text style={styles.modalConfirmText}>Add to queue</Text>
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.background },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  container: { padding: SPACING.lg, gap: SPACING.md, paddingBottom: SPACING.xl * 2 },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { fontSize: 18, fontWeight: '600', color: COLORS.primary },
  svcRow: { gap: SPACING.sm, paddingRight: SPACING.lg },
  svcPill: { paddingHorizontal: SPACING.md, paddingVertical: 8, borderRadius: RADIUS.pill, backgroundColor: COLORS.surfaceMuted },
  svcPillActive: { backgroundColor: COLORS.primary },
  svcPillText: { color: COLORS.textMain, fontSize: 13 },
  svcPillTextActive: { color: '#fff' },
  serviceName: { fontSize: 26, fontWeight: '500', color: COLORS.primary, letterSpacing: -0.5 },
  providerName: { fontSize: 14, color: COLORS.textMuted, marginBottom: SPACING.sm },
  statusSwitcher: {
    flexDirection: 'row', gap: SPACING.sm,
    padding: 4, backgroundColor: COLORS.surfaceMuted,
    borderRadius: RADIUS.pill,
  },
  statusBtn: { flex: 1, alignItems: 'center', paddingVertical: 10, borderRadius: RADIUS.pill },
  statusBtnActive: { backgroundColor: COLORS.primary },
  statusBtnText: { color: COLORS.textMuted, fontSize: 13, textTransform: 'capitalize', fontWeight: '500' },
  statusBtnTextActive: { color: '#fff' },
  nowCard: {
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.card, borderWidth: 1, borderColor: COLORS.border,
    padding: SPACING.lg, gap: SPACING.sm,
  },
  nowLabel: { fontSize: 11, letterSpacing: 2, color: COLORS.textMuted, fontWeight: '700' },
  nowToken: { fontSize: 60, fontWeight: '700', color: COLORS.primary, letterSpacing: -2, lineHeight: 66 },
  nowName: { fontSize: 15, color: COLORS.textMain },
  nowIdle: { fontSize: 20, color: COLORS.textMuted, paddingVertical: SPACING.md },
  nowActions: { flexDirection: 'row', gap: SPACING.sm, marginTop: SPACING.sm, flexWrap: 'wrap' },
  actionBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    paddingHorizontal: SPACING.md, paddingVertical: 12, borderRadius: RADIUS.pill,
  },
  actionText: { color: '#fff', fontSize: 13, fontWeight: '600' },
  sectionTitle: { fontSize: 11, letterSpacing: 2, color: COLORS.textMuted, fontWeight: '700', marginTop: SPACING.md },
  waitRow: {
    flexDirection: 'row', alignItems: 'center', gap: SPACING.md,
    padding: SPACING.md, backgroundColor: COLORS.surface,
    borderRadius: RADIUS.input, borderWidth: 1, borderColor: COLORS.border,
  },
  posBox: { width: 40, height: 40, borderRadius: 20, backgroundColor: COLORS.surfaceMuted, alignItems: 'center', justifyContent: 'center' },
  posText: { fontSize: 14, fontWeight: '700', color: COLORS.primary },
  waitName: { fontSize: 14, fontWeight: '500', color: COLORS.textMain },
  waitToken: { fontSize: 12, color: COLORS.textMuted, marginTop: 2 },
  skipSmall: { padding: 8 },
  emptyBox: { padding: SPACING.lg, alignItems: 'center' },
  emptyText: { color: COLORS.textMuted },
  codeRow: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    padding: SPACING.sm, paddingHorizontal: SPACING.md,
    backgroundColor: COLORS.surfaceMuted, borderRadius: RADIUS.pill,
    alignSelf: 'flex-start',
  },
  codeRowText: { fontSize: 14, fontWeight: '700', color: COLORS.primary, letterSpacing: 1.5 },
  codeRowHint: { fontSize: 11, color: COLORS.textMuted, marginLeft: 6 },
  waitingHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: SPACING.md },
  walkInBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    paddingHorizontal: SPACING.md, paddingVertical: 8,
    borderRadius: RADIUS.pill, borderWidth: 1, borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
  },
  walkInText: { color: COLORS.primary, fontSize: 12, fontWeight: '600' },
  modalRoot: { flex: 1, justifyContent: 'flex-end' },
  modalBackdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.4)' },
  modalCard: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: 28, borderTopRightRadius: 28,
    padding: SPACING.lg, paddingBottom: SPACING.xl,
    gap: SPACING.sm,
  },
  modalHandle: { width: 40, height: 4, borderRadius: 2, backgroundColor: COLORS.border, alignSelf: 'center', marginBottom: SPACING.sm },
  modalTitle: { fontSize: 20, fontWeight: '600', color: COLORS.primary },
  modalSub: { fontSize: 13, color: COLORS.textMuted, marginBottom: SPACING.sm },
  modalInput: {
    borderWidth: 1, borderColor: COLORS.border, borderRadius: RADIUS.input,
    padding: SPACING.md, fontSize: 16, color: COLORS.textMain,
    backgroundColor: COLORS.surface,
  },
  modalActions: { flexDirection: 'row', gap: SPACING.sm, marginTop: SPACING.md },
  modalCancel: {
    flex: 1, paddingVertical: 14, alignItems: 'center',
    borderRadius: RADIUS.pill, backgroundColor: COLORS.surfaceMuted,
  },
  modalCancelText: { color: COLORS.textMain, fontWeight: '500' },
  modalConfirm: {
    flex: 2, paddingVertical: 14, alignItems: 'center',
    borderRadius: RADIUS.pill, backgroundColor: COLORS.primary,
  },
  modalConfirmText: { color: '#fff', fontWeight: '600' },
  callBtn: {
    padding: 8, marginRight: 4,
    backgroundColor: COLORS.statusRunningBg,
    borderRadius: 16,
  },
  modalConfirmText: { color: '#fff', fontWeight: '600' },
  callBtn: {
    padding: 8, marginRight: 4,
    backgroundColor: COLORS.statusRunningBg,
    borderRadius: 16,
  },
  availHint: { fontSize: 11, color: COLORS.textMuted, marginBottom: SPACING.xs },
  availCell: {
    width: 48, paddingVertical: 8, alignItems: 'center',
    borderRadius: RADIUS.input, borderWidth: 1, borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
  },
  availCellOff: { backgroundColor: COLORS.statusDelayed, borderColor: COLORS.statusDelayed },
  availDow: { fontSize: 9, letterSpacing: 1, color: COLORS.textMuted, fontWeight: '600' },
  availNum: { fontSize: 16, fontWeight: '700', color: COLORS.primary, marginTop: 2 },
});
