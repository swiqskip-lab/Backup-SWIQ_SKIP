import React, { useEffect, useState, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Image,
  RefreshControl,
  ActivityIndicator,
  TextInput,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth, apiRequest } from '../../auth';
import { COLORS, SPACING, RADIUS, getServiceStatusInfo } from '../../theme';
import SwiqLogo from '../../components/SwiqLogo';
import NotificationBell from '../../components/NotificationBell';

interface Service {
  service_id: string;
  name: string;
  category: string;
  provider_name: string;
  description: string;
  image_url: string;
  avg_minutes_per_person: number;
  status: string;
  location: string;
  client_code?: string;
}

const CATEGORIES: { key: string; label: string; icon: any }[] = [
  { key: 'all', label: 'All', icon: 'apps-outline' },
  { key: 'clinic', label: 'Clinics', icon: 'medkit-outline' },
  { key: 'salon', label: 'Salons', icon: 'cut-outline' },
  { key: 'generic', label: 'Services', icon: 'briefcase-outline' },
];

export default function Discover() {
  const { user, token } = useAuth();
  const router = useRouter();
  const [services, setServices] = useState<Service[]>([]);
  const [active, setActive] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [cat, setCat] = useState('all');
  const [code, setCode] = useState('');
  const [codeLoading, setCodeLoading] = useState(false);
  const [topByCategory, setTopByCategory] = useState<any[]>([]);

  const load = useCallback(async () => {
    try {
      const [srv, act, top] = await Promise.all([
        apiRequest('/services', { method: 'GET' }, token),
        apiRequest('/appointments/active', { method: 'GET' }, token),
        apiRequest('/categories/top', { method: 'GET' }, token).catch(() => []),
      ]);
      setServices(srv);
      setActive(act.active);
      setTopByCategory(top || []);
    } catch (e) {
      // silent
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  const onJoinByCode = async () => {
    const c = code.trim().toUpperCase();
    if (!c) return;
    setCodeLoading(true);
    try {
      const svc = await apiRequest(`/services/by-code/${c}`, { method: 'GET' }, token);
      setCode('');
      router.push(`/service/${svc.service_id}`);
    } catch {
      Alert.alert('Invalid code', 'No service found for this code. Please check and try again.');
    } finally {
      setCodeLoading(false);
    }
  };

  const filtered = cat === 'all' ? services : services.filter((s) => s.category === cat);

  if (loading) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.loadingBox}>
          <ActivityIndicator size="large" color={COLORS.primary} />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView
        contentContainerStyle={styles.container}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} tintColor={COLORS.primary} />}
      >
        <View style={styles.topBrandRow}>
          <View style={styles.brandFrame}>
            <SwiqLogo size={64} shadow testID="home-brand-logo" />
          </View>
          <View style={styles.brandTitleWrap}>
            <Text style={styles.brandTitleSm}>SWIQ</Text>
            <Text style={styles.brandTagSm}>Skip the wait</Text>
          </View>
          <TouchableOpacity onPress={() => router.push('/(tabs)/scan')} style={styles.brandScanBtn} testID="discover-scan-shortcut">
            <Ionicons name="qr-code-outline" size={20} color={COLORS.accent} />
          </TouchableOpacity>
          <NotificationBell />
        </View>

        <View style={styles.header}>
          <Text style={styles.hello}>Hi, {user?.name?.split(' ')[0] || 'there'}</Text>
          <Text style={styles.heroTitle}>Skip the wait.{'\n'}Live your queue.</Text>
        </View>

        {active ? (
          <TouchableOpacity
            testID="discover-active-banner"
            onPress={() => router.push('/(tabs)/queue')}
            style={[styles.activeBanner, active.position === 1 && styles.activeBannerHero]}
            activeOpacity={0.88}
          >
            <View style={{ flex: 1 }}>
              {active.position === 0 ? (
                <Text style={[styles.activeCaption, { color: '#BFF0C9' }]}>IT&apos;S YOUR TURN · NOW</Text>
              ) : active.position === 1 ? (
                <Text style={[styles.activeCaption, { color: '#FFE680' }]}>🎉 YOU&apos;RE #1 · UP NEXT</Text>
              ) : (
                <Text style={styles.activeCaption}>YOU ARE IN QUEUE</Text>
              )}
              <Text style={styles.activeService} numberOfLines={1}>{active.service_name}</Text>

              <View style={styles.activeLiveStatusHeader}>
                <View style={styles.activeLiveDot} />
                <Text style={styles.activeLiveStatusTitle}>LIVE STATUS</Text>
              </View>
              <View style={styles.activeMetricsRow}>
                <View style={styles.activeMetric}>
                  <Text style={styles.activeMetricLabel}>TOKEN</Text>
                  <Text style={styles.activeMetricValue}>#{active.queue_number ?? '—'}</Text>
                </View>
                <View style={styles.activeMetricDivider} />
                <View style={styles.activeMetric}>
                  <Text style={styles.activeMetricLabel}>IN QUEUE</Text>
                  <Text style={styles.activeMetricValue}>
                    {active.position === 0 ? 'NOW' : `#${active.position}`}
                  </Text>
                </View>
                <View style={styles.activeMetricDivider} />
                <View style={styles.activeMetric}>
                  <Text style={styles.activeMetricLabel}>WAITING</Text>
                  <Text style={styles.activeMetricValue}>
                    {active.position === 0 ? '0m' : `~${active.eta_minutes}m`}
                  </Text>
                </View>
              </View>
            </View>
            <Ionicons name="arrow-forward-circle" size={44} color={COLORS.surface} />
          </TouchableOpacity>
        ) : null}

        {topByCategory.length > 0 ? (
          <View testID="home-top-cards">
            <View style={styles.topHead}>
              <Ionicons name="trophy" size={14} color={COLORS.accent} />
              <Text style={styles.topHeadText}>#1 IN EACH CATEGORY</Text>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
              {topByCategory.map((t) => (
                <TouchableOpacity
                  key={t.service_id}
                  testID={`top-card-${t.category}`}
                  onPress={() => router.push(`/service/${t.service_id}`)}
                  style={styles.topCard}
                >
                  <Image source={{ uri: t.image_url }} style={styles.topImage} />
                  <View style={styles.topOverlay}>
                    <View style={styles.topBadge}>
                      <Ionicons name="trophy" size={10} color="#fff" />
                      <Text style={styles.topBadgeText}>#1 · {String(t.category || '').toUpperCase()}</Text>
                    </View>
                    <Text style={styles.topName} numberOfLines={1}>{t.name}</Text>
                    <Text style={styles.topProv} numberOfLines={1}>{t.provider_name || t.location}</Text>
                  </View>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        ) : null}

        <View style={styles.codeBox}>
          <Ionicons name="key-outline" size={20} color={COLORS.accent} />
          <TextInput
            testID="discover-code-input"
            value={code}
            onChangeText={(t) => setCode(t.toUpperCase())}
            placeholder="Enter provider code (e.g. CLN4A82)"
            placeholderTextColor={COLORS.textMuted}
            autoCapitalize="characters"
            style={styles.codeInput}
            onSubmitEditing={onJoinByCode}
          />
          <TouchableOpacity
            testID="discover-code-submit"
            style={[styles.codeBtn, (!code || codeLoading) && { opacity: 0.5 }]}
            onPress={onJoinByCode}
            disabled={!code || codeLoading}
          >
            {codeLoading ? <ActivityIndicator color="#fff" size="small" /> : (
              <Text style={styles.codeBtnText}>Go</Text>
            )}
          </TouchableOpacity>
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={{ flexGrow: 0 }}
          contentContainerStyle={styles.catRow}
          testID="discover-categories-scroll"
        >
          {CATEGORIES.map((c) => (
            <TouchableOpacity
              key={c.key}
              testID={`discover-cat-${c.key}`}
              onPress={() => setCat(c.key)}
              style={[styles.catPill, cat === c.key && styles.catPillActive]}
            >
              <Ionicons
                name={c.icon}
                size={16}
                color={cat === c.key ? '#fff' : COLORS.textMain}
              />
              <Text style={[styles.catPillText, cat === c.key && styles.catPillTextActive]}>
                {c.label}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

        <View style={{ gap: SPACING.md }}>
          {filtered.map((s) => {
            const b = getServiceStatusInfo(s.status);
            return (
              <TouchableOpacity
                key={s.service_id}
                testID={`discover-service-${s.service_id}`}
                onPress={() => router.push(`/service/${s.service_id}`)}
                style={styles.serviceCard}
                activeOpacity={0.85}
              >
                <Image source={{ uri: s.image_url }} style={styles.serviceImage} />
                <View style={styles.serviceBody}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <Text style={styles.serviceCat}>{s.category.toUpperCase()}</Text>
                    <View style={[styles.pill, { backgroundColor: b.bg, borderColor: b.fg + '33' }]}>
                      <View style={[styles.dot, { backgroundColor: b.fg }]} />
                      <Text style={[styles.pillText, { color: b.fg }]}>{b.label}</Text>
                    </View>
                  </View>
                  <Text style={styles.serviceName}>{s.name}</Text>
                  <Text style={styles.serviceSub}>{s.provider_name} · {s.location || 'Walk-in'}</Text>
                  <View style={styles.serviceFooter}>
                    <Text style={styles.serviceAvg}>~{s.avg_minutes_per_person} min/person</Text>
                    {s.client_code ? (
                      <View style={styles.codeTag}>
                        <Ionicons name="key" size={10} color={COLORS.accent} />
                        <Text style={styles.codeTagText}>{s.client_code}</Text>
                      </View>
                    ) : null}
                  </View>
                </View>
              </TouchableOpacity>
            );
          })}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.background },
  loadingBox: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  container: { padding: SPACING.lg, gap: SPACING.lg, paddingBottom: SPACING.xl * 2 },
  topBrandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    marginTop: -4,
    marginBottom: -4,
  },
  brandFrame: {
    padding: 5,
    borderRadius: 20,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  brandTitleWrap: { flex: 1, gap: 2 },
  brandTitleSm: {
    fontSize: 22, fontWeight: '900', color: COLORS.primary, letterSpacing: -0.5,
  },
  brandTagSm: {
    fontSize: 11, color: COLORS.accent, letterSpacing: 1.8, fontWeight: '700',
  },
  brandScanBtn: {
    width: 44, height: 44, borderRadius: 22,
    backgroundColor: COLORS.surface,
    alignItems: 'center', justifyContent: 'center',
    borderWidth: 1, borderColor: COLORS.border,
  },
  header: { gap: SPACING.sm },
  hello: { fontSize: 14, letterSpacing: 1, color: COLORS.textMuted, textTransform: 'uppercase' },
  heroTitle: { fontSize: 34, fontWeight: '300', color: COLORS.primary, letterSpacing: -1, lineHeight: 40 },
  activeBanner: {
    flexDirection: 'row',
    backgroundColor: COLORS.primary,
    borderRadius: RADIUS.card,
    padding: SPACING.lg,
    alignItems: 'center',
    gap: SPACING.md,
  },
  activeBannerHero: { backgroundColor: '#B8860B' },
  activeCaption: { color: '#B8C5CB', fontSize: 11, letterSpacing: 1.5, fontWeight: '700' },
  activeService: { color: '#fff', fontSize: 17, fontWeight: '600', marginTop: 6 },
  activeLiveStatusHeader: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    marginTop: 12, marginBottom: 2,
  },
  activeLiveDot: {
    width: 7, height: 7, borderRadius: 4,
    backgroundColor: '#7BE495',
  },
  activeLiveStatusTitle: {
    fontSize: 10, fontWeight: '800', letterSpacing: 1.8,
    color: '#BFE6CC',
  },
  activeMetricsRow: {
    flexDirection: 'row', alignItems: 'center', marginTop: 6,
    backgroundColor: 'rgba(255,255,255,0.08)', borderRadius: 14, paddingVertical: 8, paddingHorizontal: 4,
  },
  activeMetric: { flex: 1, alignItems: 'center', gap: 2, paddingVertical: 2 },
  activeMetricLabel: { color: '#C9D7DE', fontSize: 9, letterSpacing: 1.2, fontWeight: '700' },
  activeMetricValue: { color: '#fff', fontSize: 18, fontWeight: '800', letterSpacing: -0.5 },
  activeMetricDivider: { width: 1, height: 28, backgroundColor: 'rgba(255,255,255,0.18)' },
  // Top #1-in-category cards
  topHead: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4, marginBottom: 6 },
  topHeadText: { fontSize: 11, letterSpacing: 1.5, fontWeight: '800', color: COLORS.accent },
  topCard: {
    width: 220, height: 120, borderRadius: RADIUS.card, overflow: 'hidden',
    backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border,
  },
  topImage: { width: '100%', height: '100%', position: 'absolute' },
  topOverlay: {
    position: 'absolute', left: 0, right: 0, bottom: 0,
    padding: 10, backgroundColor: 'rgba(12,27,41,0.78)',
    gap: 3,
  },
  topBadge: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    backgroundColor: COLORS.accent,
    alignSelf: 'flex-start',
    paddingHorizontal: 6, paddingVertical: 2, borderRadius: 10,
    marginBottom: 3,
  },
  topBadgeText: { color: '#fff', fontSize: 9, fontWeight: '800', letterSpacing: 0.5 },
  topName: { color: '#fff', fontSize: 13, fontWeight: '700' },
  topProv: { color: '#D5DCE0', fontSize: 10 },
  catRow: { gap: SPACING.sm, paddingRight: SPACING.lg, paddingVertical: 4 },
  catPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: SPACING.md,
    paddingVertical: 10,
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  catPillActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  catPillText: { fontSize: 13, color: COLORS.textMain, fontWeight: '500' },
  catPillTextActive: { color: '#fff' },
  serviceCard: {
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    overflow: 'hidden',
  },
  serviceImage: { width: '100%', height: 160 },
  serviceBody: { padding: SPACING.md, gap: 6 },
  serviceCat: { fontSize: 10, letterSpacing: 1.5, color: COLORS.textMuted, fontWeight: '600' },
  serviceName: { fontSize: 20, fontWeight: '500', color: COLORS.textMain, marginTop: 4 },
  serviceSub: { fontSize: 13, color: COLORS.textMuted },
  serviceAvg: { fontSize: 12, color: COLORS.accent, fontWeight: '500' },
  serviceFooter: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 },
  codeTag: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    paddingHorizontal: 8, paddingVertical: 3,
    borderRadius: RADIUS.pill, backgroundColor: COLORS.surfaceMuted,
  },
  codeTagText: { fontSize: 11, color: COLORS.accent, fontWeight: '700', letterSpacing: 0.5 },
  codeBox: {
    flexDirection: 'row', alignItems: 'center', gap: SPACING.sm,
    padding: SPACING.sm, paddingLeft: SPACING.md,
    backgroundColor: COLORS.surface, borderRadius: RADIUS.pill,
    borderWidth: 1, borderColor: COLORS.border,
  },
  codeInput: { flex: 1, fontSize: 14, color: COLORS.textMain, paddingVertical: 10, letterSpacing: 1 },
  codeBtn: { backgroundColor: COLORS.primary, paddingHorizontal: SPACING.md, paddingVertical: 10, borderRadius: RADIUS.pill, minWidth: 50, alignItems: 'center' },
  codeBtnText: { color: '#fff', fontWeight: '600', fontSize: 13 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 4, borderRadius: RADIUS.pill, borderWidth: 1 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  pillText: { fontSize: 11, fontWeight: '600' },
});
