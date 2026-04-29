import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Image,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  Animated,
  Modal,
  Linking,
  Share,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { apiRequest, BACKEND, useAuth } from '../../auth';
import { COLORS, SPACING, RADIUS, getServiceStatusInfo } from '../../theme';
import { to12h, prettyDate, localIso, istIso, getDayAvailabilityKind, serverNext30Days } from '../../utils/time';

export default function ServiceDetail() {
  const { id, reschedule_appt } = useLocalSearchParams<{ id: string; reschedule_appt?: string }>();
  const isReschedule = !!reschedule_appt;
  const router = useRouter();
  const { token, user } = useAuth();
  const [service, setService] = useState<any>(null);
  const [snap, setSnap] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [booking, setBooking] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [slots, setSlots] = useState<any[]>([]);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [selectedSlot, setSelectedSlot] = useState<string | null>(null);
  const [bookedSuccess, setBookedSuccess] = useState<string | null>(null);
  const successScale = useRef(new Animated.Value(0)).current;
  const blink = useRef(new Animated.Value(1)).current;

  // Blinking LIVE STATUS indicator
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(blink, { toValue: 0.25, duration: 600, useNativeDriver: true }),
        Animated.timing(blink, { toValue: 1, duration: 600, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [blink]);

  // 30-day calendar anchored on the SERVER's IST "today" — refreshed by the
  // top-level <ServerTimeSyncer/>. We treat each entry as a YYYY-MM-DD string
  // (not a Date) so device timezone never corrupts the date keys.
  const next30Days = React.useMemo(() => serverNext30Days(), []);

  const [slotsReason, setSlotsReason] = useState<string | null>(null);
  const [serviceLocked, setServiceLocked] = useState(false);
  const [serverNowHHMM, setServerNowHHMM] = useState<string | null>(null);
  const [serverTz, setServerTz] = useState<string | null>(null);

  const loadSlots = async (iso: string) => {
    setSelectedDate(iso);
    setSelectedSlot(null);
    setSlotsLoading(true);
    setSlotsReason(null);
    try {
      const res = await apiRequest(`/services/${id}/slots?date=${iso}`, { method: 'GET' }, token);
      setSlots(res.available ? res.slots : []);
      setSlotsReason(res.available ? null : (res.reason || null));
      setServiceLocked(!!res.locked);
      setServerNowHHMM(res.server_now_hhmm || null);
      setServerTz(res.timezone || null);
    } catch {
      setSlots([]);
    } finally {
      setSlotsLoading(false);
    }
  };

  useEffect(() => {
    (async () => {
      try {
        const [s, q] = await Promise.all([
          apiRequest(`/services/${id}`, { method: 'GET' }, token),
          apiRequest(`/services/${id}/queue`, { method: 'GET' }, token),
        ]);
        setService(s);
        setSnap(q);
      } catch (e: any) {
        Alert.alert('Error', e.message);
      } finally {
        setLoading(false);
      }
    })();
  }, [id, token]);

  useEffect(() => {
    if (!id) return;
    const wsUrl = BACKEND.replace(/^http/, 'ws') + `/api/ws/queue/${id}`;
    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;
    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg.type === 'queue_update') setSnap(msg.data);
      } catch {}
    };
    return () => ws.close();
  }, [id]);

  const onBook = async () => {
    setBooking(true);
    try {
      if (isReschedule) {
        // Reschedule flow — needs new date + time
        if (!selectedDate || !selectedSlot) {
          Alert.alert('Pick a slot', 'Please choose a new date and time first.');
          setBooking(false);
          return;
        }
        await apiRequest(`/appointments/${reschedule_appt}/reschedule`, {
          method: 'POST',
          body: JSON.stringify({ scheduled_date: selectedDate, scheduled_time: selectedSlot }),
        }, token);
        setBookedSuccess(`Rescheduled to ${prettyDate(selectedDate)} at ${to12h(selectedSlot)}`);
        successScale.setValue(0);
        Animated.spring(successScale, { toValue: 1, friction: 5, useNativeDriver: true }).start();
        setTimeout(() => {
          setBookedSuccess(null);
          router.replace('/(tabs)/queue');
        }, 1800);
        return;
      }
      const body: any = { service_id: id, phone: (user as any)?.phone || '' };
      if (selectedDate && selectedSlot) {
        body.scheduled_date = selectedDate;
        body.scheduled_time = selectedSlot;
      }
      await apiRequest('/appointments', {
        method: 'POST',
        body: JSON.stringify(body),
      }, token);
      const msg = selectedDate ? `Booked for ${prettyDate(selectedDate)} at ${to12h(selectedSlot)}` : 'You have joined the live queue';
      setBookedSuccess(msg);
      successScale.setValue(0);
      Animated.spring(successScale, { toValue: 1, friction: 5, useNativeDriver: true }).start();
      setTimeout(() => {
        setBookedSuccess(null);
        router.replace(selectedDate ? '/(tabs)/appointments' : '/(tabs)/queue');
      }, 1800);
    } catch (e: any) {
      Alert.alert(isReschedule ? 'Could not reschedule' : 'Could not book', e.message);
    } finally {
      setBooking(false);
    }
  };

  if (loading || !service) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.center}><ActivityIndicator size="large" color={COLORS.primary} /></View>
      </SafeAreaView>
    );
  }

  const waiting = snap?.waiting_count ?? 0;
  const etaForNew = (waiting + 1) * service.avg_minutes_per_person;
  const status = snap?.status || service.status;
  const sb = getServiceStatusInfo(status);

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={styles.container}>
        <TouchableOpacity testID="service-back-btn" onPress={() => router.back()} style={styles.backBtn}>
          <Ionicons name="arrow-back" size={22} color={COLORS.primary} />
        </TouchableOpacity>

        <Image source={{ uri: service.image_url }} style={styles.img} />

        <View style={styles.body}>
          <View style={[styles.pill, { backgroundColor: sb.bg, borderColor: sb.fg + '33' }]}>
            <View style={[styles.dot, { backgroundColor: sb.fg }]} />
            <Text style={[styles.pillText, { color: sb.fg }]}>{sb.label}</Text>
          </View>

          <Text style={styles.title}>{service.name}</Text>
          <Text style={styles.provider}>with {service.provider_name}</Text>
          <Text style={styles.location}>{service.location}</Text>

          {isReschedule ? (
            <View style={styles.reschedBanner}>
              <Ionicons name="swap-horizontal" size={14} color="#fff" />
              <Text style={styles.reschedBannerText}>Rescheduling existing appointment · Pick a new slot</Text>
            </View>
          ) : null}

          {service.gallery && service.gallery.length > 0 ? (
            <>
              <Text style={styles.sectionLabel}>GALLERY</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                {service.gallery.map((g: string, idx: number) => (
                  <Image key={idx} source={{ uri: g }} style={styles.galleryImg} />
                ))}
              </ScrollView>
            </>
          ) : null}

          <Text style={styles.desc}>{service.description}</Text>

          <View style={styles.liveStatusHeader}>
            <Animated.View style={[styles.liveStatusDot, { opacity: blink }]} />
            <Text style={styles.liveStatusTitle}>LIVE STATUS</Text>
          </View>
          <View style={styles.statRow}>
            <View style={styles.statCard}>
              <Text style={styles.statLabel}>IN QUEUE</Text>
              <Text style={styles.statValue} testID="service-waiting-count">{waiting}</Text>
            </View>
            <View style={styles.statCard}>
              <Text style={styles.statLabel}>WAITING TIME</Text>
              <Text style={styles.statValue}>~{etaForNew}m</Text>
            </View>
            <View style={styles.statCard}>
              <Text style={styles.statLabel}>AVG</Text>
              <Text style={styles.statValue}>{service.avg_minutes_per_person}m</Text>
            </View>
          </View>

          {snap?.now_serving ? (
            <View style={styles.nowServing}>
              <Text style={styles.nsLabel}>NOW SERVING</Text>
              <Text style={styles.nsValue}>Token #{snap.now_serving.queue_number}</Text>
            </View>
          ) : null}

          <View style={styles.calendarBox}>
            <View style={styles.calendarHeader}>
              <Text style={styles.calTitle}>BOOK AHEAD · NEXT 30 DAYS</Text>
              {selectedDate && service.has_published_availability ? (
                <TouchableOpacity onPress={() => { setSelectedDate(null); setSlots([]); setSelectedSlot(null); }}>
                  <Text style={styles.clearText}>Clear</Text>
                </TouchableOpacity>
              ) : null}
            </View>
            {!service.has_published_availability ? (
              <View style={styles.noAvailBox} testID="service-no-availability">
                <Ionicons name="calendar-outline" size={28} color={COLORS.textMuted} />
                <Text style={styles.noAvailTitle}>No availability published yet</Text>
                <Text style={styles.noAvailText}>
                  {`The provider hasn't set their working hours yet. Dates and time slots will appear once they publish availability. Please check back later.`}
                </Text>
              </View>
            ) : (
              <>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
              {next30Days.map((iso) => {
                const [yy, mm, dd] = iso.split('-').map(Number);
                // Build a "label-only" Date in UTC so the weekday/month text
                // matches the iso key regardless of device tz.
                const d = new Date(Date.UTC(yy, mm - 1, dd));
                const unavail = (service.unavailable_dates || []).includes(iso);
                const active = selectedDate === iso;
                const kind = getDayAvailabilityKind(service, iso);
                const hasAvail = kind === 'available';
                return (
                  <TouchableOpacity
                    key={iso}
                    testID={`cal-date-${iso}`}
                    disabled={unavail}
                    onPress={() => loadSlots(iso)}
                    style={[
                      styles.dateCell,
                      active && styles.dateCellActive,
                      unavail && styles.dateCellUnavailable,
                    ]}
                    activeOpacity={0.7}
                  >
                    <Text style={[
                      styles.dateDow,
                      active && { color: '#fff' },
                      unavail && { color: COLORS.statusDelayed },
                    ]}>
                      {d.toLocaleDateString('en', { weekday: 'short', timeZone: 'UTC' }).toUpperCase()}
                    </Text>
                    <Text style={[
                      styles.dateNum,
                      active && { color: '#fff' },
                      unavail && { color: COLORS.statusDelayed, textDecorationLine: 'line-through' },
                    ]}>
                      {dd}
                    </Text>
                    <Text style={[
                      styles.dateMon,
                      active && { color: '#fff' },
                      unavail && { color: COLORS.statusDelayed },
                    ]}>
                      {unavail ? 'OFF' : d.toLocaleDateString('en', { month: 'short', timeZone: 'UTC' }).toUpperCase()}
                    </Text>
                    {unavail ? <View style={styles.dateCellStrike} /> : null}
                    <View style={[
                      styles.dateCellDot,
                      unavail
                        ? { backgroundColor: COLORS.statusDelayed }
                        : hasAvail
                          ? { backgroundColor: COLORS.statusRunning }
                          : { backgroundColor: 'transparent' },
                      active && hasAvail && { backgroundColor: '#fff' },
                    ]} />
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            {selectedDate && slots.length > 0 ? (() => {
              // Group slots by shift label (falls back to 'All slots' when no shift assigned)
              const grouped: Record<string, any[]> = {};
              slots.forEach((s: any) => {
                const key = s.shift || 'All slots';
                if (!grouped[key]) grouped[key] = [];
                grouped[key].push(s);
              });
              const entries = Object.entries(grouped);
              return (
                <View style={{ gap: SPACING.sm }}>
                  {entries.map(([label, list]) => (
                    <View key={label}>
                      {entries.length > 1 ? (
                        <Text style={styles.shiftHeading}>{label.toUpperCase()} · {list.length} slots</Text>
                      ) : null}
                      <View style={styles.slotsGrid}>
                        {list.map((s: any) => {
                          const active = selectedSlot === s.time;
                          const past = !!s.past;
                          const booked = !s.available && !past;
                          return (
                            <TouchableOpacity
                              key={s.time}
                              testID={`slot-${s.time}`}
                              disabled={!s.available}
                              onPress={() => setSelectedSlot(s.time)}
                              style={[
                                styles.slotCell,
                                !booked && !past && !active && styles.slotCellAvailable,
                                active && styles.slotCellActive,
                                booked && styles.slotCellBooked,
                                past && styles.slotCellPast,
                              ]}
                              activeOpacity={0.7}
                            >
                              <View style={styles.slotTopRow}>
                                <View style={[
                                  styles.slotDot,
                                  active ? { backgroundColor: '#fff' }
                                    : past ? { backgroundColor: COLORS.textMuted }
                                    : booked ? { backgroundColor: COLORS.statusDelayed }
                                    : { backgroundColor: COLORS.statusRunning },
                                ]} />
                                <Text style={[
                                  styles.slotStatusTag,
                                  active ? { color: '#fff' }
                                    : past ? { color: COLORS.textMuted }
                                    : booked ? { color: COLORS.statusDelayed }
                                    : { color: COLORS.statusRunning },
                                ]}>
                                  {active ? 'SELECTED' : past ? 'PAST' : booked ? 'BOOKED' : 'OPEN'}
                                </Text>
                              </View>
                              <Text style={[
                                styles.slotTime,
                                active && { color: '#fff' },
                                booked && styles.slotTimeBooked,
                                past && styles.slotTimePast,
                              ]}>
                                {to12h(s.time)}
                              </Text>
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    </View>
                  ))}
                </View>
              );
            })() : null}

            {selectedDate && slots.length === 0 && !slotsLoading ? (
              serviceLocked ? (
                <View style={styles.lockedBox} testID="service-locked-banner">
                  <Ionicons name="lock-closed" size={18} color={COLORS.statusDelayed} />
                  <Text style={styles.lockedText}>{slotsReason || 'Bookings are temporarily locked. The provider will reactivate shortly.'}</Text>
                </View>
              ) : (
                <Text style={styles.slotEmpty}>{slotsReason || 'Provider is unavailable on this date.'}</Text>
              )
            ) : null}
            {slotsLoading ? <ActivityIndicator color={COLORS.primary} style={{ marginTop: SPACING.md }} /> : null}
              </>
            )}
          </View>

          <TouchableOpacity
            testID="service-book-btn"
            style={[styles.bookBtn, (status === 'closed' || booking || !service.has_published_availability) && { opacity: 0.5 }]}
            onPress={onBook}
            disabled={status === 'closed' || booking || !service.has_published_availability}
          >
            {booking ? <ActivityIndicator color="#fff" /> : (
              <Text style={styles.bookBtnText}>
                {!service.has_published_availability ? 'Awaiting provider availability' :
                  status === 'closed' ? 'Subscription locked' :
                  status === 'offline' && !(selectedDate && selectedSlot) ? 'Provider offline · Pick a future slot' :
                  status === 'paused' && !(selectedDate && selectedSlot) ? 'Queue paused · Pick a future slot' :
                  isReschedule ?
                    (selectedDate && selectedSlot
                      ? `Reschedule to ${prettyDate(selectedDate)} at ${to12h(selectedSlot)}`
                      : 'Pick a new slot to reschedule') :
                  selectedDate && selectedSlot ? `Book ${prettyDate(selectedDate)} at ${to12h(selectedSlot)}` :
                  `Join live queue · Token #${(snap?.queue?.length ?? 0) + 1}`}
              </Text>
            )}
          </TouchableOpacity>

          {service.client_code ? (
            <View style={styles.codeCard}>
              <View style={{ flex: 1 }}>
                <Text style={styles.codeLabel}>PROVIDER CODE</Text>
                <View style={styles.codeRow}>
                  <Text style={styles.codeValue} testID="service-client-code">{service.client_code}</Text>
                  <TouchableOpacity
                    testID="service-copy-code"
                    style={styles.copyInline}
                    onPress={async () => {
                      await Clipboard.setStringAsync(service.client_code);
                      Alert.alert('Copied', `Code ${service.client_code} copied`);
                    }}
                  >
                    <Ionicons name="copy-outline" size={16} color={COLORS.accent} />
                    <Text style={styles.copyInlineText}>Copy</Text>
                  </TouchableOpacity>
                </View>
                <Text style={styles.codeHint}>Share so others can book instantly</Text>
              </View>
              <View style={styles.qrColumn}>
                <Image
                  source={{ uri: `https://api.qrserver.com/v1/create-qr-code/?size=300x300&margin=2&data=${encodeURIComponent(service.client_code)}` }}
                  style={styles.qr}
                />
                <TouchableOpacity
                  testID="service-share-qr"
                  style={styles.shareBtn}
                  onPress={async () => {
                    const shareUrl = `https://api.qrserver.com/v1/create-qr-code/?size=600x600&margin=2&data=${encodeURIComponent(service.client_code)}`;
                    try {
                      await Share.share({
                        message: `Scan this QR or use code ${service.client_code} to book with ${service.name} on SWIQ.\n${shareUrl}`,
                        url: shareUrl,
                        title: `SWIQ · ${service.name}`,
                      });
                    } catch {}
                  }}
                >
                  <Ionicons name="share-outline" size={14} color="#fff" />
                  <Text style={styles.shareText}>Share QR</Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : null}

          {/* Secondary actions: Call + Directions */}
          <View style={styles.pairRow}>
            <TouchableOpacity
              testID="service-call-btn"
              style={[styles.pairPill, { backgroundColor: COLORS.statusRunning }]}
              onPress={() => {
                const phone = service.provider_phone || '';
                if (phone) Linking.openURL(`tel:${phone}`);
                else if (service.provider_email) Linking.openURL(`mailto:${service.provider_email}?subject=Appointment%20question`);
                else Alert.alert('No contact on file');
              }}
            >
              <Ionicons name="call" size={16} color="#fff" />
              <Text style={styles.pairText}>Call now</Text>
            </TouchableOpacity>
            <TouchableOpacity
              testID="service-directions-btn"
              style={[styles.pairPill, { backgroundColor: COLORS.accent }]}
              onPress={() => Linking.openURL(service.map_url || `https://maps.google.com/?q=${encodeURIComponent(service.location || service.name)}`)}
            >
              <Ionicons name="navigate" size={16} color="#fff" />
              <Text style={styles.pairText}>Directions</Text>
            </TouchableOpacity>
          </View>

          {service.provider_email ? (
            <TouchableOpacity
              testID="service-email-btn"
              style={styles.emailRow}
              onPress={() => Linking.openURL(`mailto:${service.provider_email}`)}
            >
              <Ionicons name="mail-outline" size={14} color={COLORS.accent} />
              <Text style={styles.emailText} numberOfLines={1}>{service.provider_email}</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      </ScrollView>

      <Modal visible={!!bookedSuccess} transparent animationType="fade">
        <View style={styles.successBackdrop}>
          <Animated.View style={[styles.successCard, { transform: [{ scale: successScale }] }]}>
            <View style={styles.successIcon}>
              <Ionicons name="checkmark" size={56} color="#fff" />
            </View>
            <Text style={styles.successTitle} testID="booking-success-text">Booked!</Text>
            <Text style={styles.successSub}>{bookedSuccess}</Text>
          </Animated.View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.background },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  container: { paddingBottom: SPACING.xl * 2 },
  backBtn: {
    position: 'absolute', top: SPACING.md, left: SPACING.md, zIndex: 2,
    backgroundColor: 'rgba(255,255,255,0.9)', width: 40, height: 40,
    borderRadius: 20, alignItems: 'center', justifyContent: 'center',
  },
  img: { width: '100%', height: 240 },
  body: { padding: SPACING.lg, gap: SPACING.sm },
  pill: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 4, borderRadius: RADIUS.pill, borderWidth: 1 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  pillText: { fontSize: 11, fontWeight: '600' },
  title: { fontSize: 28, fontWeight: '500', color: COLORS.primary, letterSpacing: -0.5, marginTop: 4 },
  provider: { fontSize: 15, color: COLORS.textMain },
  location: { fontSize: 13, color: COLORS.textMuted },
  desc: { fontSize: 14, color: COLORS.textMain, lineHeight: 20, marginTop: SPACING.sm },
  statRow: { flexDirection: 'row', gap: SPACING.sm, marginTop: 4 },
  liveStatusHeader: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    marginTop: SPACING.md, marginBottom: 2,
  },
  liveStatusDot: {
    width: 9, height: 9, borderRadius: 5,
    backgroundColor: COLORS.statusRunning,
    shadowColor: COLORS.statusRunning, shadowOpacity: 0.6, shadowRadius: 4,
  },
  liveStatusTitle: {
    fontSize: 12, fontWeight: '900', letterSpacing: 1.8, color: COLORS.statusRunning,
  },
  statCard: {
    flex: 1, padding: SPACING.md,
    backgroundColor: COLORS.surface, borderRadius: RADIUS.input,
    borderWidth: 1, borderColor: COLORS.border, alignItems: 'center',
  },
  statLabel: { fontSize: 10, letterSpacing: 1.5, color: COLORS.textMuted, fontWeight: '700' },
  statValue: { fontSize: 20, fontWeight: '600', color: COLORS.primary, marginTop: 4 },
  nowServing: {
    flexDirection: 'row', justifyContent: 'space-between',
    padding: SPACING.md, backgroundColor: COLORS.surfaceMuted,
    borderRadius: RADIUS.input, marginTop: SPACING.md,
  },
  nsLabel: { fontSize: 11, color: COLORS.textMuted, letterSpacing: 1.5, fontWeight: '700' },
  nsValue: { fontSize: 15, fontWeight: '600', color: COLORS.accent },
  bookBtn: {
    backgroundColor: COLORS.primary, borderRadius: RADIUS.pill,
    paddingVertical: 16, alignItems: 'center', marginTop: SPACING.lg,
  },
  bookBtnText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  codeCard: {
    flexDirection: 'row', alignItems: 'center', gap: SPACING.md,
    backgroundColor: COLORS.surfaceMuted,
    padding: SPACING.md, borderRadius: RADIUS.input,
    marginTop: SPACING.sm,
  },
  codeLabel: { fontSize: 10, letterSpacing: 2, color: COLORS.textMuted, fontWeight: '700' },
  codeRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, marginTop: 4, flexWrap: 'wrap' },
  codeValue: { fontSize: 24, fontWeight: '800', color: COLORS.primary, letterSpacing: 2 },
  codeHint: { fontSize: 11, color: COLORS.textMuted, marginTop: 4 },
  copyInline: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    paddingHorizontal: 10, paddingVertical: 4,
    borderRadius: RADIUS.pill, backgroundColor: COLORS.surface,
    borderWidth: 1, borderColor: COLORS.border,
  },
  copyInlineText: { fontSize: 11, color: COLORS.accent, fontWeight: '600' },
  qrColumn: { alignItems: 'center', gap: 6 },
  qr: { width: 96, height: 96, backgroundColor: '#fff', borderRadius: 6 },
  shareBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    paddingHorizontal: 10, paddingVertical: 5,
    borderRadius: RADIUS.pill, backgroundColor: COLORS.primary,
  },
  shareText: { fontSize: 11, color: '#fff', fontWeight: '600' },
  copyBtn: { display: 'none', width: 0, height: 0 },
  reschedBanner: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    marginTop: SPACING.sm,
    paddingVertical: 10, paddingHorizontal: 12,
    borderRadius: RADIUS.pill, backgroundColor: COLORS.statusPaused,
  },
  reschedBannerText: { color: '#fff', fontSize: 12, fontWeight: '700', letterSpacing: 0.3 },
  pairRow: { flexDirection: 'row', gap: SPACING.sm, marginTop: SPACING.sm },
  pairPill: {
    flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    gap: 8, paddingVertical: 12, borderRadius: RADIUS.pill,
  },
  pairText: { color: '#fff', fontSize: 14, fontWeight: '700' },
  emailRow: {
    alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 6,
    paddingHorizontal: 14, paddingVertical: 8,
    borderRadius: RADIUS.pill, borderWidth: 1, borderColor: COLORS.border,
    backgroundColor: COLORS.surface, marginTop: 8,
  },
  emailText: { fontSize: 13, fontWeight: '500', color: COLORS.accent },
  calendarBox: { marginTop: SPACING.md, gap: SPACING.sm },
  calendarHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  calTitle: { fontSize: 11, letterSpacing: 1.5, color: COLORS.textMuted, fontWeight: '700' },
  clearText: { color: COLORS.accent, fontSize: 12, fontWeight: '500' },
  dateCell: {
    width: 60, paddingVertical: 10, alignItems: 'center',
    borderRadius: RADIUS.input, borderWidth: 1.5, borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    position: 'relative', overflow: 'hidden',
  },
  dateCellActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  dateCellUnavailable: {
    backgroundColor: COLORS.statusDelayedBg,
    borderColor: COLORS.statusDelayed + '66',
    opacity: 0.92,
  },
  dateCellStrike: {
    position: 'absolute', left: 6, right: 6, top: '50%',
    height: 1.5, backgroundColor: COLORS.statusDelayed + '77', transform: [{ rotate: '-14deg' }],
  },
  dateCellDot: {
    position: 'absolute', top: 5, right: 6,
    width: 6, height: 6, borderRadius: 3,
  },
  dateDow: { fontSize: 10, letterSpacing: 1, color: COLORS.textMuted, fontWeight: '600' },
  dateNum: { fontSize: 20, fontWeight: '700', color: COLORS.primary, marginTop: 2 },
  dateMon: { fontSize: 10, color: COLORS.textMuted, marginTop: 2 },
  slotsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: SPACING.sm },
  shiftHeading: { fontSize: 11, fontWeight: '800', color: COLORS.accent, letterSpacing: 2, marginTop: SPACING.sm, marginBottom: 6 },
  slotCell: {
    minWidth: 96, paddingHorizontal: 14, paddingVertical: 10,
    borderRadius: 14, borderWidth: 1.5, borderColor: COLORS.border,
    backgroundColor: COLORS.surface, gap: 4,
  },
  slotCellAvailable: {
    borderColor: COLORS.statusRunning + '55',
    backgroundColor: COLORS.statusRunningBg,
  },
  slotCellActive: {
    backgroundColor: COLORS.statusRunning,
    borderColor: COLORS.statusRunning,
  },
  slotCellBooked: {
    backgroundColor: COLORS.statusDelayedBg,
    borderColor: COLORS.statusDelayed + '44',
    opacity: 0.85,
  },
  slotCellPast: {
    backgroundColor: COLORS.surfaceMuted,
    borderColor: COLORS.border,
    opacity: 0.55,
  },
  slotTimePast: { color: COLORS.textMuted, textDecorationLine: 'line-through', fontWeight: '600' },
  serverNow: {
    fontSize: 11,
    color: COLORS.textMuted,
    fontWeight: '700',
    letterSpacing: 0.4,
    marginTop: SPACING.sm,
    marginBottom: 4,
    textAlign: 'center',
  },
  noAvailBox: {
    alignItems: 'center',
    paddingVertical: SPACING.lg,
    paddingHorizontal: SPACING.md,
    gap: 8,
  },
  noAvailTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.primary,
    marginTop: 4,
  },
  noAvailText: {
    fontSize: 12,
    color: COLORS.textMuted,
    textAlign: 'center',
    lineHeight: 17,
    paddingHorizontal: SPACING.sm,
  },
  slotTopRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  slotDot: { width: 7, height: 7, borderRadius: 4 },
  slotStatusTag: { fontSize: 9, fontWeight: '800', letterSpacing: 1.2 },
  slotTime: { fontSize: 15, color: COLORS.primary, fontWeight: '800', letterSpacing: -0.2 },
  slotTimeBooked: { color: COLORS.statusDelayed, textDecorationLine: 'line-through', fontWeight: '700' },
  slotEmpty: { color: COLORS.textMuted, fontSize: 13, marginTop: SPACING.md, textAlign: 'center' },
  lockedBox: {
    flexDirection: 'row', alignItems: 'flex-start', gap: 10,
    padding: SPACING.md, marginTop: SPACING.md,
    backgroundColor: COLORS.statusDelayed + '14',
    borderRadius: RADIUS.input,
    borderWidth: 1, borderColor: COLORS.statusDelayed + '33',
  },
  lockedText: { flex: 1, color: COLORS.statusDelayed, fontSize: 13, fontWeight: '600', lineHeight: 18 },
  barcode: { display: 'none', width: 0, height: 0 },
  actionRow: { flexDirection: 'row', gap: 8, marginTop: SPACING.sm, flexWrap: 'wrap' },
  actionPill: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    paddingHorizontal: 12, paddingVertical: 8,
    borderRadius: RADIUS.pill, borderWidth: 1, borderColor: COLORS.border,
    backgroundColor: COLORS.surface, maxWidth: 220,
  },
  actionPillText: { fontSize: 12, fontWeight: '600', color: COLORS.primary },
  sectionLabel: { fontSize: 11, letterSpacing: 1.5, color: COLORS.textMuted, fontWeight: '700', marginTop: SPACING.md },
  galleryImg: { width: 160, height: 110, borderRadius: RADIUS.input, backgroundColor: COLORS.surfaceMuted },
  successBackdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.5)', alignItems: 'center', justifyContent: 'center' },
  successCard: {
    backgroundColor: COLORS.surface, borderRadius: 28,
    padding: SPACING.xl, alignItems: 'center',
    maxWidth: 320, width: '80%',
  },
  successIcon: {
    width: 96, height: 96, borderRadius: 48,
    backgroundColor: COLORS.statusRunning,
    alignItems: 'center', justifyContent: 'center',
    marginBottom: SPACING.md,
  },
  successTitle: { fontSize: 22, fontWeight: '600', color: COLORS.primary, marginBottom: 4 },
  successSub: { fontSize: 14, color: COLORS.textMuted, textAlign: 'center' },
});
