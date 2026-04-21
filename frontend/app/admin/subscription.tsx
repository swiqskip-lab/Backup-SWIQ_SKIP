import React, { useCallback, useEffect, useState } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TextInput, TouchableOpacity,
  Switch, ActivityIndicator, Alert, KeyboardAvoidingView, Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter, useFocusEffect } from 'expo-router';
import { apiRequest, useAuth } from '../../auth';
import { COLORS, SPACING, RADIUS } from '../../theme';

type Plan = { price: number; discount_pct: number; enabled: boolean };
type Config = {
  enabled: boolean;
  free_trial_days: number;
  payment_mode: string;
  razorpay_key_id?: string;
  plans: { monthly: Plan; quarterly: Plan; yearly: Plan };
  bank_details: { account_holder: string; account_number: string; ifsc: string; bank_name: string; upi_id: string };
};

export default function AdminSubscription() {
  const { token } = useAuth();
  const router = useRouter();
  const [cfg, setCfg] = useState<Config | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [subs, setSubs] = useState<any[]>([]);
  const [promos, setPromos] = useState<any[]>([]);
  const [promoCode, setPromoCode] = useState('');
  const [promoDisc, setPromoDisc] = useState('10');

  const load = async () => {
    try {
      const [c, s, p] = await Promise.all([
        apiRequest('/admin/subscription/config', { method: 'GET' }, token),
        apiRequest('/admin/subscriptions', { method: 'GET' }, token),
        apiRequest('/admin/promos', { method: 'GET' }, token),
      ]);
      setCfg(c); setSubs(s || []); setPromos(p || []);
    } catch (e: any) {
      Alert.alert('Error', e.message);
    } finally { setLoading(false); }
  };
  useFocusEffect(useCallback(() => { load(); }, []));

  const patch = (k: keyof Config, v: any) => setCfg((prev) => prev ? ({ ...prev, [k]: v }) : prev);
  const patchPlan = (k: 'monthly' | 'quarterly' | 'yearly', p: Partial<Plan>) =>
    setCfg((prev) => prev ? ({ ...prev, plans: { ...prev.plans, [k]: { ...prev.plans[k], ...p } } }) : prev);
  const patchBank = (k: string, v: string) =>
    setCfg((prev) => prev ? ({ ...prev, bank_details: { ...prev.bank_details, [k]: v } }) : prev);

  const save = async () => {
    if (!cfg) return;
    setSaving(true);
    try {
      await apiRequest('/admin/subscription/config', {
        method: 'PUT',
        body: JSON.stringify({
          enabled: cfg.enabled,
          free_trial_days: Number(cfg.free_trial_days) || 0,
          plans: cfg.plans,
          bank_details: cfg.bank_details,
          payment_mode: cfg.payment_mode,
          razorpay_key_id: cfg.razorpay_key_id || '',
        }),
      }, token);
      Alert.alert('Saved', 'Subscription configuration updated');
      load();
    } catch (e: any) {
      Alert.alert('Error', e.message);
    } finally { setSaving(false); }
  };

  const addPromo = async () => {
    if (!promoCode || !promoDisc) return;
    try {
      await apiRequest('/admin/promos', {
        method: 'POST',
        body: JSON.stringify({ code: promoCode.trim().toUpperCase(), discount_pct: Number(promoDisc) }),
      }, token);
      setPromoCode(''); setPromoDisc('10');
      load();
    } catch (e: any) { Alert.alert('Error', e.message); }
  };

  const delPromo = async (code: string) => {
    try {
      await apiRequest(`/admin/promos/${code}`, { method: 'DELETE' }, token);
      load();
    } catch (e: any) { Alert.alert('Error', e.message); }
  };

  const extendSub = async (id: string) => {
    try {
      await apiRequest(`/admin/subscriptions/${id}/extend`, {
        method: 'POST',
        body: JSON.stringify({ days: 7 }),
      }, token);
      load();
    } catch (e: any) { Alert.alert('Error', e.message); }
  };

  if (loading || !cfg) {
    return <SafeAreaView style={styles.safe}><View style={styles.center}><ActivityIndicator size="large" color={COLORS.primary} /></View></SafeAreaView>;
  }

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
          <View style={styles.header}>
            <TouchableOpacity onPress={() => router.back()} testID="admin-sub-back">
              <Ionicons name="arrow-back" size={22} color={COLORS.primary} />
            </TouchableOpacity>
            <Text style={styles.title}>Subscriptions</Text>
            <View style={{ width: 22 }} />
          </View>

          {/* Master toggle */}
          <View style={styles.bigToggleCard}>
            <View style={{ flex: 1 }}>
              <Text style={styles.bigToggleTitle}>Subscription Mode</Text>
              <Text style={styles.bigToggleSub}>
                {cfg.enabled
                  ? 'Clients see subscription screens · Expired services auto-close'
                  : 'OFF · Clients can\'t see subscription UI (great while you configure keys)'}
              </Text>
            </View>
            <Switch
              testID="admin-sub-master-toggle"
              value={cfg.enabled}
              onValueChange={(v) => patch('enabled', v)}
              trackColor={{ false: COLORS.border, true: COLORS.primary }}
              thumbColor={'#fff'}
            />
          </View>

          <Text style={styles.section}>FREE TRIAL</Text>
          <View style={styles.card}>
            <Text style={styles.label}>TRIAL DAYS FOR NEW CLIENTS</Text>
            <TextInput
              testID="admin-sub-trial-days"
              value={String(cfg.free_trial_days)}
              onChangeText={(t) => patch('free_trial_days', Number(t) || 0)}
              keyboardType="numeric"
              style={styles.input}
            />
            <Text style={styles.hint}>Each newly-signed-up client gets this many trial days automatically.</Text>
          </View>

          <Text style={styles.section}>PAYMENT MODE</Text>
          <View style={styles.modeRow}>
            {(['mock', 'razorpay'] as const).map((m) => (
              <TouchableOpacity
                key={m}
                testID={`admin-sub-mode-${m}`}
                style={[styles.modePill, cfg.payment_mode === m && styles.modePillActive]}
                onPress={() => patch('payment_mode', m)}
              >
                <Text style={[styles.modePillText, cfg.payment_mode === m && { color: '#fff' }]}>
                  {m === 'mock' ? 'Mock (no real money)' : 'Razorpay'}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
          {cfg.payment_mode === 'razorpay' ? (
            <TextInput
              testID="admin-sub-rzp-key"
              value={cfg.razorpay_key_id || ''}
              onChangeText={(t) => patch('razorpay_key_id', t)}
              placeholder="rzp_live_XXXXXXXXXXXX"
              placeholderTextColor={COLORS.textMuted}
              style={styles.input}
              autoCapitalize="none"
            />
          ) : null}

          <Text style={styles.section}>PRICING PLANS (₹)</Text>
          {(['monthly', 'quarterly', 'yearly'] as const).map((k) => {
            const p = cfg.plans[k];
            const label = k === 'monthly' ? 'Monthly' : k === 'quarterly' ? 'Quarterly (3 mo)' : 'Yearly (12 mo)';
            return (
              <View key={k} style={styles.planCard}>
                <View style={styles.planHead}>
                  <Text style={styles.planTitle}>{label}</Text>
                  <Switch
                    testID={`admin-sub-plan-${k}-enabled`}
                    value={p.enabled}
                    onValueChange={(v) => patchPlan(k, { enabled: v })}
                    trackColor={{ false: COLORS.border, true: COLORS.primary }}
                    thumbColor={'#fff'}
                  />
                </View>
                <View style={styles.row2}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.miniLabel}>BASE PRICE</Text>
                    <TextInput
                      testID={`admin-sub-plan-${k}-price`}
                      value={String(p.price)}
                      onChangeText={(t) => patchPlan(k, { price: Number(t) || 0 })}
                      keyboardType="numeric"
                      style={styles.input}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.miniLabel}>DISCOUNT %</Text>
                    <TextInput
                      testID={`admin-sub-plan-${k}-disc`}
                      value={String(p.discount_pct)}
                      onChangeText={(t) => patchPlan(k, { discount_pct: Number(t) || 0 })}
                      keyboardType="numeric"
                      style={styles.input}
                    />
                  </View>
                </View>
                <Text style={styles.hint}>
                  Final: ₹{Math.round(p.price * (1 - (p.discount_pct || 0) / 100))}
                </Text>
              </View>
            );
          })}

          <Text style={styles.section}>BANK / UPI FOR RECEIVING PAYMENTS</Text>
          <View style={styles.card}>
            <Text style={styles.label}>ACCOUNT HOLDER</Text>
            <TextInput testID="admin-bank-holder" value={cfg.bank_details.account_holder} onChangeText={(t) => patchBank('account_holder', t)} style={styles.input} placeholder="Your name" placeholderTextColor={COLORS.textMuted} />
            <Text style={styles.label}>ACCOUNT NUMBER</Text>
            <TextInput testID="admin-bank-acc" value={cfg.bank_details.account_number} onChangeText={(t) => patchBank('account_number', t)} style={styles.input} placeholder="1234 5678 9012" placeholderTextColor={COLORS.textMuted} keyboardType="numeric" />
            <Text style={styles.label}>IFSC</Text>
            <TextInput testID="admin-bank-ifsc" value={cfg.bank_details.ifsc} onChangeText={(t) => patchBank('ifsc', t.toUpperCase())} style={styles.input} placeholder="HDFC0001234" placeholderTextColor={COLORS.textMuted} autoCapitalize="characters" />
            <Text style={styles.label}>BANK NAME</Text>
            <TextInput testID="admin-bank-name" value={cfg.bank_details.bank_name} onChangeText={(t) => patchBank('bank_name', t)} style={styles.input} placeholder="HDFC Bank" placeholderTextColor={COLORS.textMuted} />
            <Text style={styles.label}>UPI ID</Text>
            <TextInput testID="admin-bank-upi" value={cfg.bank_details.upi_id} onChangeText={(t) => patchBank('upi_id', t)} style={styles.input} placeholder="admin@upi" placeholderTextColor={COLORS.textMuted} autoCapitalize="none" />
          </View>

          <Text style={styles.section}>PROMO CODES</Text>
          <View style={styles.card}>
            <View style={styles.row2}>
              <View style={{ flex: 2 }}>
                <Text style={styles.miniLabel}>CODE</Text>
                <TextInput testID="admin-promo-code" value={promoCode} onChangeText={(t) => setPromoCode(t.toUpperCase())} style={styles.input} placeholder="LAUNCH50" placeholderTextColor={COLORS.textMuted} autoCapitalize="characters" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.miniLabel}>% OFF</Text>
                <TextInput testID="admin-promo-disc" value={promoDisc} onChangeText={setPromoDisc} style={styles.input} keyboardType="numeric" />
              </View>
              <TouchableOpacity testID="admin-promo-add" onPress={addPromo} style={styles.addBtn}>
                <Ionicons name="add" size={22} color="#fff" />
              </TouchableOpacity>
            </View>
            {promos.length ? promos.map((p) => (
              <View key={p.code} style={styles.promoRow}>
                <Text style={styles.promoCode}>{p.code}</Text>
                <Text style={styles.promoPct}>{p.discount_pct}% OFF</Text>
                <Text style={styles.promoUses}>used {p.uses_count}</Text>
                <TouchableOpacity testID={`admin-promo-del-${p.code}`} onPress={() => delPromo(p.code)}>
                  <Ionicons name="trash-outline" size={18} color={COLORS.statusDelayed} />
                </TouchableOpacity>
              </View>
            )) : <Text style={styles.empty}>No promo codes yet.</Text>}
          </View>

          <TouchableOpacity testID="admin-sub-save" style={[styles.saveBtn, saving && { opacity: 0.6 }]} onPress={save} disabled={saving}>
            {saving ? <ActivityIndicator color="#fff" /> : <Text style={styles.saveText}>Save configuration</Text>}
          </TouchableOpacity>

          <Text style={styles.section}>CLIENT SUBSCRIPTIONS ({subs.length})</Text>
          {subs.length === 0 ? (
            <Text style={styles.empty}>No subscriptions yet. Clients appear here automatically after trial starts.</Text>
          ) : subs.map((s) => (
            <View key={s.subscription_id} style={styles.subCard}>
              <View style={{ flex: 1 }}>
                <Text style={styles.subName}>{s.user_name || s.user_email}</Text>
                <Text style={styles.subMeta}>{s.service_name || s.user_email}</Text>
                <View style={styles.subBadgeRow}>
                  <View style={[styles.subBadge, s.status === 'active' && { backgroundColor: '#E0F7E9' }, s.status === 'trial' && { backgroundColor: '#FFF3D6' }, s.status === 'expired' && { backgroundColor: COLORS.statusDelayedBg }]}>
                    <Text style={[styles.subBadgeText, s.status === 'active' && { color: '#1F6B3A' }, s.status === 'trial' && { color: '#8B6B00' }, s.status === 'expired' && { color: COLORS.statusDelayed }]}>
                      {String(s.status).toUpperCase()}
                    </Text>
                  </View>
                  {s.plan ? <Text style={styles.subPlan}>{s.plan}</Text> : null}
                  {s.days_left ? <Text style={styles.subDays}>{s.days_left}d left</Text> : null}
                </View>
              </View>
              <TouchableOpacity testID={`admin-sub-extend-${s.subscription_id}`} onPress={() => extendSub(s.subscription_id)} style={styles.extendBtn}>
                <Ionicons name="add" size={14} color={COLORS.primary} />
                <Text style={styles.extendText}>+7d</Text>
              </TouchableOpacity>
            </View>
          ))}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.background },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  container: { padding: SPACING.lg, gap: SPACING.sm, paddingBottom: SPACING.xl * 2 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontSize: 18, fontWeight: '700', color: COLORS.primary },
  section: { fontSize: 11, letterSpacing: 2, color: COLORS.textMuted, fontWeight: '800', marginTop: SPACING.md, marginBottom: 2 },
  label: { fontSize: 10, letterSpacing: 1.5, color: COLORS.textMuted, fontWeight: '700', marginTop: 8 },
  miniLabel: { fontSize: 9, letterSpacing: 1, color: COLORS.textMuted, fontWeight: '700' },
  hint: { fontSize: 11, color: COLORS.textMuted, fontStyle: 'italic', marginTop: 6 },
  input: { borderWidth: 1, borderColor: COLORS.border, borderRadius: RADIUS.input, padding: SPACING.sm, fontSize: 14, color: COLORS.textMain, backgroundColor: COLORS.surface, marginTop: 4 },
  bigToggleCard: { flexDirection: 'row', gap: SPACING.md, alignItems: 'center', backgroundColor: COLORS.surface, borderRadius: RADIUS.card, padding: SPACING.md, borderWidth: 1, borderColor: COLORS.border },
  bigToggleTitle: { fontSize: 16, fontWeight: '700', color: COLORS.primary },
  bigToggleSub: { fontSize: 11, color: COLORS.textMuted, marginTop: 4 },
  card: { backgroundColor: COLORS.surface, borderRadius: RADIUS.card, padding: SPACING.md, borderWidth: 1, borderColor: COLORS.border, gap: 4 },
  planCard: { backgroundColor: COLORS.surface, borderRadius: RADIUS.card, padding: SPACING.md, borderWidth: 1, borderColor: COLORS.border },
  planHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 },
  planTitle: { fontSize: 14, fontWeight: '700', color: COLORS.primary },
  row2: { flexDirection: 'row', gap: 8, alignItems: 'flex-end' },
  modeRow: { flexDirection: 'row', gap: 8 },
  modePill: { flex: 1, padding: 10, borderRadius: RADIUS.pill, borderWidth: 1, borderColor: COLORS.border, alignItems: 'center', backgroundColor: COLORS.surface },
  modePillActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  modePillText: { fontSize: 12, fontWeight: '700', color: COLORS.textMain },
  addBtn: { width: 44, height: 44, borderRadius: 22, backgroundColor: COLORS.primary, alignItems: 'center', justifyContent: 'center' },
  promoRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8, borderTopWidth: 1, borderTopColor: COLORS.border, marginTop: 4 },
  promoCode: { flex: 1, fontSize: 14, fontWeight: '700', color: COLORS.primary, letterSpacing: 1 },
  promoPct: { fontSize: 12, color: COLORS.accent, fontWeight: '700' },
  promoUses: { fontSize: 11, color: COLORS.textMuted },
  empty: { fontSize: 12, color: COLORS.textMuted, fontStyle: 'italic', textAlign: 'center', paddingVertical: 12 },
  saveBtn: { marginTop: SPACING.lg, backgroundColor: COLORS.primary, borderRadius: RADIUS.pill, paddingVertical: 14, alignItems: 'center' },
  saveText: { color: '#fff', fontSize: 15, fontWeight: '700' },
  subCard: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: COLORS.surface, borderRadius: RADIUS.card, padding: SPACING.md, borderWidth: 1, borderColor: COLORS.border },
  subName: { fontSize: 14, fontWeight: '700', color: COLORS.primary },
  subMeta: { fontSize: 11, color: COLORS.textMuted, marginTop: 2 },
  subBadgeRow: { flexDirection: 'row', gap: 6, alignItems: 'center', marginTop: 6 },
  subBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: RADIUS.pill, backgroundColor: COLORS.surfaceMuted },
  subBadgeText: { fontSize: 10, fontWeight: '800', letterSpacing: 1 },
  subPlan: { fontSize: 11, color: COLORS.textMuted, textTransform: 'capitalize' },
  subDays: { fontSize: 11, color: COLORS.accent, fontWeight: '700' },
  extendBtn: { flexDirection: 'row', alignItems: 'center', gap: 2, paddingHorizontal: 10, paddingVertical: 6, borderWidth: 1, borderColor: COLORS.border, borderRadius: RADIUS.pill, backgroundColor: COLORS.surfaceMuted },
  extendText: { fontSize: 11, color: COLORS.primary, fontWeight: '700' },
});
