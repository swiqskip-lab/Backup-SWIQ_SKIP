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
  Linking,
  Image,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { apiRequest, BACKEND, useAuth } from '../../auth';
import { COLORS, SPACING, RADIUS } from '../../theme';
import { to12h, prettyDate } from '../../utils/time';

export default function StaffDashboard() {
  const { user, token } = useAuth();
  const isOwner = user?.role === 'admin' || (user as any)?.staff_role !== 'assistant';
  const router = useRouter();
  const [services, setServices] = useState<any[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [snap, setSnap] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);
  const [walkInModal, setWalkInModal] = useState(false);
  const [walkInName, setWalkInName] = useState('');
  const [walkInPhone, setWalkInPhone] = useState('');
  const [walkInDate, setWalkInDate] = useState('');
  const [walkInTime, setWalkInTime] = useState('');
  const [walkInSlots, setWalkInSlots] = useState<any[]>([]);
  const [walkInSlotsLoading, setWalkInSlotsLoading] = useState(false);
  const [bookingsDate, setBookingsDate] = useState<string>(new Date().toISOString().slice(0, 10));
  const [bookings, setBookings] = useState<any[]>([]);
  const [selectedAppt, setSelectedAppt] = useState<any | null>(null);
  const [apptUser, setApptUser] = useState<any | null>(null);
  const [rescheduleDate, setRescheduleDate] = useState<string>('');
  const [rescheduleTime, setRescheduleTime] = useState<string>('');
  const [rescheduleSlots, setRescheduleSlots] = useState<any[]>([]);
  const [rescheduleSlotsLoading, setRescheduleSlotsLoading] = useState(false);
  const [slotEditorDate, setSlotEditorDate] = useState<string | null>(null);
  const [slotEditorSlots, setSlotEditorSlots] = useState<any[]>([]);
  const [stats, setStats] = useState<any>(null);
  const [bookingFilter, setBookingFilter] = useState<string>('all');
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
    if (snap?.status && snap.status !== 'running') {
      Alert.alert('Service not running', 'Set status to "Running" before calling the next patient.');
      return;
    }
    const waitingNow = (snap?.queue || []).filter((a: any) => a.status === 'waiting');
    const nowServing = snap?.now_serving;
    if (!nowServing && waitingNow.length === 0) {
      Alert.alert('Empty queue', 'There is nobody waiting.');
      return;
    }
    setWorking(true);
    try {
      const res = await apiRequest(`/services/${selected}/call-next`, { method: 'POST' }, token);
      if (!res?.next) {
        Alert.alert('Queue finished', 'No more patients in the queue.');
      }
      // refresh bookings + stats too
      loadBookings();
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
      const body: any = { name: walkInName.trim(), phone: walkInPhone.trim() };
      if (walkInDate && walkInTime) {
        body.scheduled_date = walkInDate;
        body.scheduled_time = walkInTime;
      }
      await apiRequest(`/services/${selected}/walk-in`, {
        method: 'POST',
        body: JSON.stringify(body),
      }, token);
      setWalkInName(''); setWalkInPhone(''); setWalkInDate(''); setWalkInTime(''); setWalkInSlots([]);
      setWalkInModal(false);
      loadBookings();
    } catch (e: any) {
      Alert.alert('Error', e.message);
    }
  };

  const loadWalkInSlots = async (iso: string) => {
    if (!selected) return;
    setWalkInDate(iso);
    setWalkInTime('');
    setWalkInSlotsLoading(true);
    try {
      const r = await apiRequest(`/services/${selected}/slots?date=${iso}`, { method: 'GET' }, token);
      setWalkInSlots(r.available ? r.slots : []);
    } catch {
      setWalkInSlots([]);
    } finally {
      setWalkInSlotsLoading(false);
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
      setServices((prev) => prev.map((s) => s.service_id === selected ? updated : s));
    } catch (e: any) {
      Alert.alert('Error', e.message);
    }
  };

  const openSlotEditor = async (iso: string) => {
    if (!selected) return;
    setSlotEditorDate(iso);
    try {
      const r = await apiRequest(`/services/${selected}/slots?date=${iso}`, { method: 'GET' }, token);
      setSlotEditorSlots(r.slots || []);
    } catch {
      setSlotEditorSlots([]);
    }
  };

  const toggleSlotBlocked = async (time: string) => {
    if (!selected || !service || !slotEditorDate) return;
    const current = service.unavailable_slots || {};
    const forDate = new Set((current[slotEditorDate] || []) as string[]);
    if (forDate.has(time)) forDate.delete(time); else forDate.add(time);
    const next = { ...current, [slotEditorDate]: Array.from(forDate) };
    try {
      const updated = await apiRequest(`/services/${selected}/availability`, {
        method: 'POST',
        body: JSON.stringify({ unavailable_slots: next }),
      }, token);
      setServices((prev) => prev.map((s) => s.service_id === selected ? updated : s));
      // Refresh slot grid locally
      setSlotEditorSlots((prev) => prev.map((s) => s.time === time ? { ...s, blocked: !s.blocked, available: s.blocked } : s));
    } catch (e: any) {
      Alert.alert('Error', e.message);
    }
  };

  const loadBookings = useCallback(async () => {
    if (!selected || !bookingsDate) return;
    try {
      const [r, s] = await Promise.all([
        apiRequest(`/appointments/by-date?service_id=${selected}&date=${bookingsDate}`, { method: 'GET' }, token),
        apiRequest(`/services/${selected}/stats?date=${bookingsDate}`, { method: 'GET' }, token),
      ]);
      setBookings(r.appointments || []);
      setStats(s);
    } catch {
      setBookings([]);
      setStats(null);
    }
  }, [selected, bookingsDate, token]);

  useEffect(() => { loadBookings(); }, [loadBookings]);

  const loadRescheduleSlots = async (iso: string) => {
    if (!selected) return;
    setRescheduleDate(iso);
    setRescheduleTime('');
    setRescheduleSlotsLoading(true);
    try {
      const r = await apiRequest(`/services/${selected}/slots?date=${iso}`, { method: 'GET' }, token);
      setRescheduleSlots(r.available ? r.slots : []);
    } catch {
      setRescheduleSlots([]);
    } finally {
      setRescheduleSlotsLoading(false);
    }
  };

  const openApptDetail = async (a: any) => {
    setSelectedAppt(a);
    setApptUser(null);
    setRescheduleDate('');
    setRescheduleTime('');
    setRescheduleSlots([]);
    if (a.user_id && !a.user_id.startsWith('walkin_')) {
      try {
        const u = await apiRequest(`/users/${a.user_id}`, { method: 'GET' }, token);
        setApptUser(u);
      } catch {
        setApptUser({ name: a.user_name, phone: a.user_phone });
      }
    } else {
      setApptUser({ name: a.user_name, phone: a.user_phone, walkin: true });
    }
  };

  const staffCancelAppt = async () => {
    if (!selectedAppt) return;
    Alert.prompt?.('Reason', 'Why cancel?', async (reason) => {
      try {
        await apiRequest(`/appointments/${selectedAppt.appointment_id}/cancel`, {
          method: 'POST',
          body: JSON.stringify({ reason: reason || 'Staff cancelled' }),
        }, token);
        setSelectedAppt(null);
        loadBookings();
      } catch (e: any) { Alert.alert('Error', e.message); }
    });
    // Fallback for web (Alert.prompt not supported)
    if (!(Alert as any).prompt) {
      try {
        await apiRequest(`/appointments/${selectedAppt.appointment_id}/cancel`, {
          method: 'POST',
          body: JSON.stringify({ reason: 'Staff cancelled' }),
        }, token);
        setSelectedAppt(null);
        loadBookings();
      } catch (e: any) { Alert.alert('Error', e.message); }
    }
  };

  const staffReschedule = async () => {
    if (!selectedAppt || !rescheduleDate || !rescheduleTime) return;
    try {
      await apiRequest(`/appointments/${selectedAppt.appointment_id}/reschedule`, {
        method: 'POST',
        body: JSON.stringify({ scheduled_date: rescheduleDate, scheduled_time: rescheduleTime }),
      }, token);
      setSelectedAppt(null);
      loadBookings();
      Alert.alert('Rescheduled', `Appointment moved to ${prettyDate(rescheduleDate)} at ${to12h(rescheduleTime)}`);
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
          <>
            <Text style={styles.switchLabel}>MANAGING SERVICE</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={styles.svcRow}>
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
          </>
        )}

        <Text style={styles.serviceName}>{service?.name}</Text>
        <Text style={styles.providerName}>{service?.provider_name}</Text>

        {service?.category ? (
          <TouchableOpacity
            testID="staff-category-readonly"
            style={styles.categoryChip}
            onPress={() => isOwner ? router.push('/edit-profile') : null}
            activeOpacity={isOwner ? 0.7 : 1}
          >
            <Ionicons name="lock-closed" size={11} color={COLORS.textMuted} />
            <Text style={styles.categoryChipText}>{service.category.toUpperCase()}</Text>
            <Text style={styles.categoryChipHint}>{isOwner ? 'Change in Edit profile' : 'Read-only for assistants'}</Text>
          </TouchableOpacity>
        ) : null}

        {service?.client_code ? (
          <View style={styles.qrCard}>
            <View style={styles.qrImageWrap}>
              <Image
                source={{ uri: `https://api.qrserver.com/v1/create-qr-code/?data=${encodeURIComponent('swiq://service/' + service.client_code)}&size=200x200&margin=4` }}
                style={styles.qrImage}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.qrTitle}>Your service QR</Text>
              <Text style={styles.qrSub}>Customers scan to jump straight to this profile.</Text>
              <TouchableOpacity onPress={() => copyCode(service.client_code)} style={styles.qrCodeRow}>
                <Ionicons name="key" size={12} color={COLORS.accent} />
                <Text style={styles.qrCode}>{service.client_code}</Text>
                <Ionicons name="copy-outline" size={12} color={COLORS.textMuted} />
              </TouchableOpacity>
            </View>
          </View>
        ) : null}

        {!isOwner ? (
          <View style={styles.assistantBanner}>
            <Ionicons name="shield-half" size={14} color={COLORS.accent} />
            <Text style={styles.assistantBannerText}>You're signed in as an assistant. The owner manages the schedule & profile.</Text>
          </View>
        ) : null}

        <View style={styles.statusSwitcher}>
          {(['running', 'paused', 'closed'] as const).map((s) => {
            const COLOR_MAP: Record<string, string> = {
              running: COLORS.statusRunning,  // green
              paused: COLORS.statusPaused,    // orange
              closed: COLORS.statusDelayed,   // red
            };
            const LABELS: Record<string, string> = {
              running: 'Online',
              paused: 'Paused',
              closed: 'Offline',
            };
            const active = snap?.status === s;
            return (
              <TouchableOpacity
                key={s}
                testID={`staff-status-${s}`}
                onPress={() => toggleStatus(s)}
                disabled={working}
                style={[
                  styles.statusBtn,
                  active && { backgroundColor: COLOR_MAP[s] },
                ]}
              >
                <View style={[styles.statusDot, { backgroundColor: active ? '#fff' : COLOR_MAP[s] }]} />
                <Text style={[styles.statusBtnText, active && { color: '#fff' }]}>
                  {LABELS[s]}
                </Text>
              </TouchableOpacity>
            );
          })}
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

        <Text style={styles.sectionTitle}>BOOKINGS · {bookingsDate}</Text>
        {stats ? (
          <View style={styles.statsRow} testID="staff-stats-card">
            <TouchableOpacity
              testID="staff-stat-attended"
              onPress={() => setBookingFilter(bookingFilter === 'done' ? 'all' : 'done')}
              style={[styles.statBox, { backgroundColor: COLORS.statusRunningBg }, bookingFilter === 'done' && styles.statBoxActive]}
            >
              <Text style={[styles.statNum, { color: COLORS.statusRunning }]}>{stats.attended || 0}</Text>
              <Text style={styles.statLbl}>Attended</Text>
            </TouchableOpacity>
            <TouchableOpacity
              testID="staff-stat-left"
              onPress={() => setBookingFilter(bookingFilter === 'skipped' ? 'all' : 'skipped')}
              style={[styles.statBox, { backgroundColor: COLORS.statusPausedBg }, bookingFilter === 'skipped' && styles.statBoxActive]}
            >
              <Text style={[styles.statNum, { color: COLORS.statusPaused }]}>{stats.skipped || 0}</Text>
              <Text style={styles.statLbl}>Left</Text>
            </TouchableOpacity>
            <TouchableOpacity
              testID="staff-stat-cancelled"
              onPress={() => setBookingFilter(bookingFilter === 'cancelled' ? 'all' : 'cancelled')}
              style={[styles.statBox, { backgroundColor: COLORS.statusDelayedBg }, bookingFilter === 'cancelled' && styles.statBoxActive]}
            >
              <Text style={[styles.statNum, { color: COLORS.statusDelayed }]}>{(stats.cancelled_by_customer || 0) + (stats.cancelled_by_staff || 0)}</Text>
              <Text style={styles.statLbl}>Cancelled</Text>
            </TouchableOpacity>
            <TouchableOpacity
              testID="staff-stat-total"
              onPress={() => setBookingFilter('all')}
              style={[styles.statBox, { backgroundColor: COLORS.surfaceMuted }, bookingFilter === 'all' && styles.statBoxActive]}
            >
              <Text style={[styles.statNum, { color: COLORS.primary }]}>{stats.total || 0}</Text>
              <Text style={styles.statLbl}>Total</Text>
            </TouchableOpacity>
          </View>
        ) : null}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, marginBottom: 8 }}>
          {Array.from({ length: 14 }).map((_, i) => {
            const d = new Date();
            d.setDate(d.getDate() + i);
            const iso = d.toISOString().slice(0, 10);
            const active = bookingsDate === iso;
            return (
              <TouchableOpacity
                key={iso}
                testID={`staff-bookings-date-${iso}`}
                onPress={() => setBookingsDate(iso)}
                style={[styles.dayPill, active && styles.dayPillActive]}
              >
                <Text style={[styles.dayDow, active && { color: '#fff' }]}>
                  {d.toLocaleDateString('en', { weekday: 'short' }).toUpperCase()}
                </Text>
                <Text style={[styles.dayNum, active && { color: '#fff' }]}>{d.getDate()}</Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {bookings.length === 0 ? (
          <View style={styles.emptyBox}><Text style={styles.emptyText}>No appointments on this day</Text></View>
        ) : (
          (bookingFilter === 'all' ? bookings : bookings.filter((a: any) => a.status === bookingFilter)).map((a: any) => (
            <TouchableOpacity
              key={a.appointment_id}
              testID={`staff-booking-${a.appointment_id}`}
              style={styles.bookingRow}
              onPress={() => openApptDetail(a)}
            >
              <View style={styles.bookingTimeBox}>
                <Text style={styles.bookingTime}>{a.scheduled_time ? to12h(a.scheduled_time) : '—'}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.bookingName}>{a.user_name}</Text>
                <Text style={styles.bookingMeta}>
                  {a.user_phone ? a.user_phone + ' · ' : ''}Token #{a.queue_number} · {a.status}
                </Text>
                {a.status === 'cancelled' && a.cancellation_reason ? (
                  <Text style={styles.bookingReason} numberOfLines={2}>
                    ✕ {a.cancellation_reason}{a.cancelled_by ? ` (by ${a.cancelled_by})` : ''}
                  </Text>
                ) : null}
                {a.rescheduled_from ? (
                  <Text style={styles.bookingResched}>↩︎ From {a.rescheduled_from}</Text>
                ) : null}
              </View>
              <Ionicons name="chevron-forward" size={18} color={COLORS.textMuted} />
            </TouchableOpacity>
          ))
        )}

        <Text style={styles.sectionTitle}>AVAILABILITY · NEXT 30 DAYS</Text>
        <Text style={styles.availHint}>Tap a date for slot-level control · Long-press to mark the whole day off.</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
          {Array.from({ length: 30 }).map((_, i) => {
            const d = new Date();
            d.setDate(d.getDate() + i);
            const iso = d.toISOString().slice(0, 10);
            const off = (service?.unavailable_dates || []).includes(iso);
            const hasPartial = Boolean(((service?.unavailable_slots || {})[iso] || []).length);
            return (
              <TouchableOpacity
                key={iso}
                testID={`staff-avail-${iso}`}
                onPress={() => openSlotEditor(iso)}
                onLongPress={() => toggleDateUnavailable(iso)}
                style={[styles.availCell, off && styles.availCellOff]}
              >
                <Text style={[styles.availDow, off && { color: '#fff' }]}>
                  {d.toLocaleDateString('en', { weekday: 'short' }).toUpperCase()}
                </Text>
                <Text style={[styles.availNum, off && { color: '#fff' }]}>{d.getDate()}</Text>
                {hasPartial && !off ? <View style={styles.partialDot} /> : null}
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
            />
            <Text style={styles.modalSub}>Pick a date + slot (leave blank to add to live queue now)</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 6 }}>
              {Array.from({ length: 14 }).map((_, i) => {
                const d = new Date();
                d.setDate(d.getDate() + i);
                const iso = d.toISOString().slice(0, 10);
                const off = (service?.unavailable_dates || []).includes(iso);
                const active = walkInDate === iso;
                return (
                  <TouchableOpacity
                    key={iso}
                    testID={`staff-walkin-date-${iso}`}
                    disabled={off}
                    onPress={() => loadWalkInSlots(iso)}
                    style={[styles.dayPill, active && styles.dayPillActive, off && { opacity: 0.4 }]}
                  >
                    <Text style={[styles.dayDow, active && { color: '#fff' }]}>
                      {d.toLocaleDateString('en', { weekday: 'short' }).toUpperCase()}
                    </Text>
                    <Text style={[styles.dayNum, active && { color: '#fff' }]}>{d.getDate()}</Text>
                    <Text style={[styles.dayMon, active && { color: '#fff' }]}>
                      {d.toLocaleDateString('en', { month: 'short' }).toUpperCase()}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
            {walkInSlotsLoading ? (
              <ActivityIndicator color={COLORS.primary} style={{ marginTop: 12 }} />
            ) : walkInDate && walkInSlots.length > 0 ? (
              <>
                <View style={styles.legendRow}>
                  <View style={styles.legendItem}><View style={[styles.legendDot, { backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border }]} /><Text style={styles.legendText}>Available</Text></View>
                  <View style={styles.legendItem}><View style={[styles.legendDot, { backgroundColor: COLORS.primary }]} /><Text style={styles.legendText}>Selected</Text></View>
                  <View style={styles.legendItem}><View style={[styles.legendDot, { backgroundColor: COLORS.statusDelayedBg, borderWidth: 1, borderColor: COLORS.statusDelayed }]} /><Text style={styles.legendText}>Booked</Text></View>
                </View>
                <ScrollView style={{ maxHeight: 200 }}>
                  <View style={styles.slotGridLarge}>
                    {walkInSlots.map((s: any) => {
                      const active = walkInTime === s.time;
                      return (
                        <TouchableOpacity
                          key={s.time}
                          testID={`staff-walkin-slot-${s.time}`}
                          disabled={!s.available}
                          onPress={() => setWalkInTime(s.time)}
                          style={[
                            styles.slotLarge,
                            active && styles.slotLargeActive,
                            !s.available && styles.slotLargeBooked,
                          ]}
                        >
                          <Text style={[
                            styles.slotLargeTime,
                            active && { color: '#fff' },
                            !s.available && { color: COLORS.statusDelayed },
                          ]}>
                            {to12h(s.time)}
                          </Text>
                          {!s.available ? <Text style={styles.slotLargeTag}>Booked</Text> : null}
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </ScrollView>
              </>
            ) : walkInDate && !walkInSlotsLoading ? (
              <Text style={styles.hintRow}>Provider unavailable on this date.</Text>
            ) : null}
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

      {/* Appointment detail / reschedule / cancel modal */}
      <Modal visible={!!selectedAppt} animationType="slide" transparent onRequestClose={() => setSelectedAppt(null)}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.modalRoot}>
          <TouchableOpacity style={styles.modalBackdrop} activeOpacity={1} onPress={() => setSelectedAppt(null)} />
          <View style={styles.modalCard}>
            <View style={styles.modalHandle} />
            {selectedAppt ? (
              <>
                <Text style={styles.modalTitle}>{apptUser?.name || selectedAppt.user_name}</Text>
                {apptUser?.email ? <Text style={styles.modalSub}>{apptUser.email}</Text> : null}
                {apptUser?.phone ? (
                  <TouchableOpacity onPress={() => Linking.openURL(`tel:${apptUser.phone}`)}>
                    <Text style={[styles.modalSub, { color: COLORS.accent }]}>📞 {apptUser.phone}</Text>
                  </TouchableOpacity>
                ) : null}
                {apptUser?.address ? <Text style={styles.modalSub}>{apptUser.address}</Text> : null}
                <Text style={styles.apptBadge}>
                  Token #{selectedAppt.queue_number} · {selectedAppt.scheduled_time ? to12h(selectedAppt.scheduled_time) : 'live queue'} · {selectedAppt.status}
                </Text>
                {selectedAppt.cancellation_reason ? (
                  <Text style={styles.cancelReasonText}>Reason: {selectedAppt.cancellation_reason}</Text>
                ) : null}

                <Text style={styles.label}>RESCHEDULE · PICK A NEW DATE</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 6 }}>
                  {Array.from({ length: 30 }).map((_, i) => {
                    const d = new Date();
                    d.setDate(d.getDate() + i);
                    const iso = d.toISOString().slice(0, 10);
                    const off = (service?.unavailable_dates || []).includes(iso);
                    const active = rescheduleDate === iso;
                    return (
                      <TouchableOpacity
                        key={iso}
                        testID={`staff-resched-date-${iso}`}
                        disabled={off}
                        onPress={() => loadRescheduleSlots(iso)}
                        style={[styles.dayPill, active && styles.dayPillActive, off && { opacity: 0.4 }]}
                      >
                        <Text style={[styles.dayDow, active && { color: '#fff' }]}>
                          {d.toLocaleDateString('en', { weekday: 'short' }).toUpperCase()}
                        </Text>
                        <Text style={[styles.dayNum, active && { color: '#fff' }]}>{d.getDate()}</Text>
                        <Text style={[styles.dayMon, active && { color: '#fff' }]}>
                          {d.toLocaleDateString('en', { month: 'short' }).toUpperCase()}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>

                {rescheduleDate ? (
                  <>
                    <Text style={styles.label}>PICK A NEW TIME</Text>
                    {rescheduleSlotsLoading ? (
                      <ActivityIndicator color={COLORS.primary} style={{ marginTop: 12 }} />
                    ) : rescheduleSlots.length === 0 ? (
                      <Text style={styles.hintRow}>Provider unavailable on this date.</Text>
                    ) : (
                      <>
                        <View style={styles.legendRow}>
                          <View style={styles.legendItem}><View style={[styles.legendDot, { backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border }]} /><Text style={styles.legendText}>Available</Text></View>
                          <View style={styles.legendItem}><View style={[styles.legendDot, { backgroundColor: COLORS.primary }]} /><Text style={styles.legendText}>Selected</Text></View>
                          <View style={styles.legendItem}><View style={[styles.legendDot, { backgroundColor: COLORS.statusDelayedBg, borderWidth: 1, borderColor: COLORS.statusDelayed }]} /><Text style={styles.legendText}>Booked</Text></View>
                        </View>
                        <ScrollView style={{ maxHeight: 200 }}>
                          <View style={styles.slotGridLarge}>
                            {rescheduleSlots.map((s: any) => {
                              const active = rescheduleTime === s.time;
                              return (
                                <TouchableOpacity
                                  key={s.time}
                                  testID={`staff-resched-slot-${s.time}`}
                                  disabled={!s.available}
                                  onPress={() => setRescheduleTime(s.time)}
                                  style={[
                                    styles.slotLarge,
                                    active && styles.slotLargeActive,
                                    !s.available && styles.slotLargeBooked,
                                  ]}
                                >
                                  <Text style={[
                                    styles.slotLargeTime,
                                    active && { color: '#fff' },
                                    !s.available && { color: COLORS.statusDelayed },
                                  ]}>
                                    {to12h(s.time)}
                                  </Text>
                                  {!s.available ? (
                                    <Text style={styles.slotLargeTag}>Booked</Text>
                                  ) : null}
                                </TouchableOpacity>
                              );
                            })}
                          </View>
                        </ScrollView>
                      </>
                    )}
                  </>
                ) : (
                  <Text style={styles.hintRow}>Tap a date above to see available time slots.</Text>
                )}

                <View style={styles.modalActions}>
                  <TouchableOpacity
                    testID="staff-appt-cancel-btn"
                    style={[styles.modalCancel, { backgroundColor: COLORS.statusDelayedBg }]}
                    onPress={staffCancelAppt}
                  >
                    <Text style={[styles.modalCancelText, { color: COLORS.statusDelayed }]}>Cancel appt</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    testID="staff-appt-resched-btn"
                    style={[styles.modalConfirm, (!rescheduleDate || !rescheduleTime) && { opacity: 0.5 }]}
                    onPress={staffReschedule}
                    disabled={!rescheduleDate || !rescheduleTime}
                  >
                    <Text style={styles.modalConfirmText}>
                      {rescheduleDate && rescheduleTime ? `Reschedule to ${to12h(rescheduleTime)}` : 'Reschedule'}
                    </Text>
                  </TouchableOpacity>
                </View>
              </>
            ) : null}
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Slot-level availability editor */}
      <Modal visible={!!slotEditorDate} animationType="slide" transparent onRequestClose={() => setSlotEditorDate(null)}>
        <View style={styles.modalRoot}>
          <TouchableOpacity style={styles.modalBackdrop} activeOpacity={1} onPress={() => setSlotEditorDate(null)} />
          <View style={[styles.modalCard, { maxHeight: '80%' }]}>
            <View style={styles.modalHandle} />
            <Text style={styles.modalTitle}>Slots · {prettyDate(slotEditorDate)}</Text>
            <Text style={styles.modalSub}>Tap a slot to block/unblock it for customers.</Text>
            <ScrollView>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {slotEditorSlots.map((s) => (
                  <TouchableOpacity
                    key={s.time}
                    testID={`staff-slot-toggle-${s.time}`}
                    style={[
                      styles.slotEditCell,
                      s.blocked && { backgroundColor: COLORS.statusDelayed, borderColor: COLORS.statusDelayed },
                      s.booked > 0 && !s.blocked && { backgroundColor: COLORS.statusPausedBg },
                    ]}
                    onPress={() => toggleSlotBlocked(s.time)}
                  >
                    <Text style={[styles.slotEditTime, s.blocked && { color: '#fff' }]}>{to12h(s.time)}</Text>
                    {s.booked > 0 ? <Text style={styles.slotEditBooked}>{s.booked}/{s.capacity}</Text> : null}
                  </TouchableOpacity>
                ))}
              </View>
            </ScrollView>
            <TouchableOpacity
              style={[styles.modalConfirm, { marginTop: SPACING.md }]}
              onPress={() => setSlotEditorDate(null)}
            >
              <Text style={styles.modalConfirmText}>Done</Text>
            </TouchableOpacity>
          </View>
        </View>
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
  switchLabel: { fontSize: 10, letterSpacing: 2, color: COLORS.textMuted, fontWeight: '700', marginTop: SPACING.sm },
  categoryChip: {
    alignSelf: 'flex-start',
    flexDirection: 'row', alignItems: 'center', gap: 6,
    paddingHorizontal: 10, paddingVertical: 5,
    borderRadius: RADIUS.pill,
    backgroundColor: COLORS.surfaceMuted,
    borderWidth: 1, borderColor: COLORS.border,
    marginTop: 4, marginBottom: SPACING.sm,
  },
  categoryChipText: { fontSize: 11, fontWeight: '700', color: COLORS.primary, letterSpacing: 1.5 },
  categoryChipHint: { fontSize: 10, color: COLORS.textMuted, fontStyle: 'italic', marginLeft: 4 },
  statusSwitcher: {
    flexDirection: 'row', gap: SPACING.sm,
    padding: 4, backgroundColor: COLORS.surfaceMuted,
    borderRadius: RADIUS.pill,
  },
  statusBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 10, borderRadius: RADIUS.pill },
  statusBtnActive: { backgroundColor: COLORS.primary },
  statusBtnText: { color: COLORS.textMuted, fontSize: 13, fontWeight: '600' },
  statusBtnTextActive: { color: '#fff' },
  statusDot: { width: 8, height: 8, borderRadius: 4 },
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
  qrCard: {
    flexDirection: 'row', alignItems: 'center', gap: SPACING.md,
    padding: SPACING.md, borderRadius: RADIUS.card,
    backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border,
  },
  qrImageWrap: {
    padding: 6, borderRadius: 12,
    backgroundColor: '#fff', borderWidth: 1, borderColor: COLORS.border,
  },
  qrImage: { width: 96, height: 96, borderRadius: 6, backgroundColor: '#fff' },
  qrTitle: { fontSize: 14, fontWeight: '700', color: COLORS.primary },
  qrSub: { fontSize: 11, color: COLORS.textMuted, marginTop: 2 },
  qrCodeRow: {
    flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8,
    paddingHorizontal: 10, paddingVertical: 6,
    borderRadius: 999, backgroundColor: COLORS.surfaceMuted, alignSelf: 'flex-start',
  },
  qrCode: { fontSize: 12, fontWeight: '700', color: COLORS.primary, letterSpacing: 1.2 },
  assistantBanner: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999,
    backgroundColor: '#E8F1FF', borderWidth: 1, borderColor: COLORS.border,
  },
  assistantBannerText: { fontSize: 11, color: COLORS.primary, fontWeight: '600', flex: 1 },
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
  availHint: { fontSize: 11, color: COLORS.textMuted, marginBottom: SPACING.xs },
  availCell: {
    width: 48, paddingVertical: 8, alignItems: 'center',
    borderRadius: RADIUS.input, borderWidth: 1, borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
  },
  availCellOff: { backgroundColor: COLORS.statusDelayed, borderColor: COLORS.statusDelayed },
  availDow: { fontSize: 9, letterSpacing: 1, color: COLORS.textMuted, fontWeight: '600' },
  availNum: { fontSize: 16, fontWeight: '700', color: COLORS.primary, marginTop: 2 },
  partialDot: {
    position: 'absolute', top: 4, right: 4, width: 6, height: 6,
    borderRadius: 3, backgroundColor: COLORS.statusPaused,
  },
  dayPill: {
    width: 64, paddingVertical: 10, alignItems: 'center',
    borderRadius: RADIUS.input, borderWidth: 1, borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
  },
  dayPillActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  dayDow: { fontSize: 9, letterSpacing: 1, color: COLORS.textMuted, fontWeight: '600' },
  dayNum: { fontSize: 20, fontWeight: '700', color: COLORS.primary, marginTop: 2 },
  dayMon: { fontSize: 9, letterSpacing: 1, color: COLORS.textMuted, fontWeight: '600', marginTop: 2 },
  slotGridLarge: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: SPACING.sm },
  slotLarge: {
    minWidth: 92, paddingHorizontal: 12, paddingVertical: 12,
    borderRadius: RADIUS.input, borderWidth: 1, borderColor: COLORS.border,
    backgroundColor: COLORS.surface, alignItems: 'center', justifyContent: 'center',
  },
  slotLargeActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  slotLargeBooked: { backgroundColor: COLORS.statusDelayedBg, borderColor: COLORS.statusDelayed },
  slotLargeTime: { fontSize: 14, fontWeight: '700', color: COLORS.primary, letterSpacing: 0.3 },
  slotLargeTag: { fontSize: 9, color: COLORS.statusDelayed, marginTop: 2, fontWeight: '700', letterSpacing: 0.5 },
  legendRow: { flexDirection: 'row', gap: SPACING.md, marginTop: SPACING.sm, flexWrap: 'wrap' },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  legendDot: { width: 12, height: 12, borderRadius: 3 },
  legendText: { fontSize: 11, color: COLORS.textMuted, fontWeight: '600' },
  hintRow: { fontSize: 12, color: COLORS.textMuted, marginTop: SPACING.md, textAlign: 'center', fontStyle: 'italic' },
  bookingRow: {
    flexDirection: 'row', alignItems: 'center', gap: SPACING.md,
    padding: SPACING.sm, backgroundColor: COLORS.surface,
    borderRadius: RADIUS.input, borderWidth: 1, borderColor: COLORS.border,
  },
  bookingTimeBox: {
    width: 60, paddingVertical: 6, alignItems: 'center',
    backgroundColor: COLORS.surfaceMuted, borderRadius: RADIUS.input,
  },
  bookingTime: { fontSize: 13, fontWeight: '700', color: COLORS.primary },
  bookingName: { fontSize: 14, fontWeight: '600', color: COLORS.textMain },
  bookingMeta: { fontSize: 11, color: COLORS.textMuted, marginTop: 2 },
  apptBadge: { fontSize: 12, color: COLORS.textMuted, marginTop: SPACING.sm, textTransform: 'capitalize' },
  cancelReasonText: { fontSize: 13, color: COLORS.statusDelayed, marginTop: 4, fontStyle: 'italic' },
  label: { fontSize: 10, letterSpacing: 1.5, color: COLORS.textMuted, fontWeight: '700', marginTop: SPACING.md },
  slotEditCell: {
    paddingHorizontal: 12, paddingVertical: 8,
    borderRadius: RADIUS.pill, borderWidth: 1, borderColor: COLORS.border,
    backgroundColor: COLORS.surface, alignItems: 'center', minWidth: 70,
  },
  slotEditTime: { fontSize: 12, color: COLORS.textMain, fontWeight: '600' },
  slotEditBooked: { fontSize: 9, color: COLORS.statusPaused, marginTop: 2 },
  statsRow: { flexDirection: 'row', gap: 6, marginTop: 4 },
  statBox: { flex: 1, padding: SPACING.sm, borderRadius: RADIUS.input, alignItems: 'center' },
  statNum: { fontSize: 22, fontWeight: '800' },
  statLbl: { fontSize: 10, color: COLORS.textMuted, letterSpacing: 1, marginTop: 2 },
  statBoxActive: { borderWidth: 2, borderColor: COLORS.primary },
  bookingReason: { fontSize: 11, color: COLORS.statusDelayed, marginTop: 3, fontStyle: 'italic' },
  bookingResched: { fontSize: 10, color: COLORS.statusPaused, marginTop: 2 },
});
