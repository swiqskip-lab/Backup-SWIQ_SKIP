import React, { useCallback, useState } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TextInput, TouchableOpacity,
  ActivityIndicator, Alert, KeyboardAvoidingView, Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { apiRequest, useAuth } from '../auth';
import { COLORS, SPACING, RADIUS } from '../theme';

export default function ClientSubscription() {
  const { token } = useAuth();
  const router = useRouter();
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [selectedPlan, setSelectedPlan] = useState<'monthly' | 'quarterly' | 'yearly'>('monthly');
  const [promo, setPromo] = useState('');
  const [promoMsg, setPromoMsg] = useState<string | null>(null);
  const [paying, setPaying] = useState(false);

  const load = async () => {
    try {
      const r = await apiRequest('/subscription/mine', { method: 'GET' }, token);
      setData(r);
    } catch (e: any) {
      Alert.alert('Error', e.message);
    } finally {
      setLoading(false);
    }
  };
  useFocusEffect(useCallback(() => { load(); }, []));

  const applyPromo = async () => {
    if (!promo.trim()) { setPromoMsg(null); return; }
    try {
      const r = await apiRequest('/subscription/validate-promo', {
        method: 'POST',
        body: JSON.stringify({ code: promo.trim().toUpperCase(), plan: selectedPlan }),
      }, token);
      setPromoMsg(`✓ ${r.promo.discount_pct}% off applied · Final ₹${r.final_price}`);
    } catch (e: any) {
      setPromoMsg(`✗ ${e.message}`);
    }
  };

  const pay = async () => {
    setPaying(true);
    try {
      // Simulate 2-sec bank transfer animation for mock mode
      await new Promise((resolve) => setTimeout(resolve, 1800));
      const r = await apiRequest('/subscription/subscribe', {
        method: 'POST',
        body: JSON.stringify({ plan: selectedPlan, promo_code: promo.trim().toUpperCase() || null }),
      }, token);
      Alert.alert('Payment Successful', `Amount: ₹${r.payment.amount}\nValid till: ${new Date(r.expires_at).toLocaleDateString()}`);
      load();
    } catch (e: any) {
      Alert.alert('Payment Failed', e.message);
    } finally { setPaying(false); }
  };

  if (loading) {
    return <SafeAreaView style={styles.safe}><View style={styles.center}><ActivityIndicator size="large" color={COLORS.primary} /></View></SafeAreaView>;
  }

  if (!data?.applicable) {
    return (
      <SafeAreaView style={styles.safe}><View style={styles.center}><Text style={styles.info}>Subscriptions are only for clients.</Text></View></SafeAreaView>
    );
  }

  // If subscription mode is OFF globally, hide fully
  if (!data.enabled) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.header}>
          <TouchableOpacity onPress={() => router.back()}><Ionicons name="arrow-back" size={22} color={COLORS.primary} /></TouchableOpacity>
          <Text style={styles.title}>Subscription</Text>
          <View style={{ width: 22 }} />
        </View>
        <View style={styles.center}>
          <Ionicons name="lock-closed-outline" size={42} color={COLORS.textMuted} />
          <Text style={[styles.info, { marginTop: 8 }]}>Subscription mode isn't active yet.</Text>
          <Text style={[styles.info, { fontSize: 12 }]}>The platform admin will enable this soon.</Text>
        </View>
      </SafeAreaView>
    );
  }

  const sub = data.subscription;
  const plans = data.plans;
  const bank = data.bank_details || {};
  const p = plans[selectedPlan];
  const finalPrice = p ? Math.round(p.price * (1 - (p.discount_pct || 0) / 100)) : 0;
  const statusColor =
    sub.status === 'active' ? '#1F6B3A' :
    sub.status === 'trial' ? '#8B6B00' :
    COLORS.statusDelayed;
  const statusBg =
    sub.status === 'active' ? '#E0F7E9' :
    sub.status === 'trial' ? '#FFF3D6' :
    COLORS.statusDelayedBg;

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
          <View style={styles.header}>
            <TouchableOpacity onPress={() => router.back()} testID="sub-back"><Ionicons name="arrow-back" size={22} color={COLORS.primary} /></TouchableOpacity>
            <Text style={styles.title}>Subscription</Text>
            <View style={{ width: 22 }} />
          </View>

          {/* Current status */}
          <View style={[styles.statusCard, { backgroundColor: statusBg }]}>
            <Text style={[styles.statusTxt, { color: statusColor }]}>{String(sub.status).toUpperCase()}</Text>
            {sub.status === 'trial' ? (
              <Text style={styles.statusBig}>{sub.days_left}<Text style={styles.statusSmall}> days trial left</Text></Text>
            ) : sub.status === 'active' ? (
              <Text style={styles.statusBig}>{sub.days_left}<Text style={styles.statusSmall}> days active</Text></Text>
            ) : (
              <Text style={styles.statusBigDanger}>Expired · Service paused</Text>
            )}
            {sub.status === 'expired' ? (
              <Text style={styles.statusWarn}>Subscribe now to re-activate your service immediately.</Text>
            ) : null}
          </View>

          <Text style={styles.section}>CHOOSE A PLAN</Text>
          {(['monthly', 'quarterly', 'yearly'] as const).map((k) => {
            const pl = plans[k];
            if (!pl || !pl.enabled) return null;
            const final = Math.round(pl.price * (1 - (pl.discount_pct || 0) / 100));
            const label = k === 'monthly' ? 'Monthly' : k === 'quarterly' ? 'Quarterly' : 'Yearly';
            const desc = k === 'monthly' ? '30 days' : k === 'quarterly' ? '90 days · Save more' : '365 days · Best value';
            const active = selectedPlan === k;
            return (
              <TouchableOpacity
                key={k}
                testID={`sub-plan-${k}`}
                onPress={() => setSelectedPlan(k)}
                style={[styles.planCard, active && styles.planCardActive]}
              >
                <View style={{ flex: 1 }}>
                  <Text style={[styles.planLabel, active && { color: '#fff' }]}>{label}</Text>
                  <Text style={[styles.planDesc, active && { color: 'rgba(255,255,255,0.8)' }]}>{desc}</Text>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={[styles.planPrice, active && { color: '#fff' }]}>₹{final}</Text>
                  {pl.discount_pct ? (
                    <Text style={[styles.planDisc, active && { color: 'rgba(255,255,255,0.8)' }]}>
                      {pl.discount_pct}% off · <Text style={styles.strike}>₹{pl.price}</Text>
                    </Text>
                  ) : null}
                </View>
              </TouchableOpacity>
            );
          })}

          <Text style={styles.section}>PROMO CODE</Text>
          <View style={styles.row}>
            <TextInput
              testID="sub-promo-input"
              value={promo}
              onChangeText={(t) => { setPromo(t.toUpperCase()); setPromoMsg(null); }}
              placeholder="LAUNCH50"
              placeholderTextColor={COLORS.textMuted}
              autoCapitalize="characters"
              style={[styles.input, { flex: 1 }]}
            />
            <TouchableOpacity testID="sub-promo-apply" onPress={applyPromo} style={styles.applyBtn}>
              <Text style={styles.applyBtnText}>Apply</Text>
            </TouchableOpacity>
          </View>
          {promoMsg ? <Text style={[styles.hint, promoMsg.startsWith('✓') && { color: '#1F6B3A' }, promoMsg.startsWith('✗') && { color: COLORS.statusDelayed }]}>{promoMsg}</Text> : null}

          {/* Bank details */}
          {bank.account_holder || bank.upi_id ? (
            <>
              <Text style={styles.section}>PAYMENT BENEFICIARY</Text>
              <View style={styles.bankCard}>
                {bank.account_holder ? <Text style={styles.bankLine}><Text style={styles.bankKey}>Account holder · </Text>{bank.account_holder}</Text> : null}
                {bank.bank_name ? <Text style={styles.bankLine}><Text style={styles.bankKey}>Bank · </Text>{bank.bank_name}</Text> : null}
                {bank.account_number ? <Text style={styles.bankLine}><Text style={styles.bankKey}>A/C · </Text>••{String(bank.account_number).slice(-4)}</Text> : null}
                {bank.ifsc ? <Text style={styles.bankLine}><Text style={styles.bankKey}>IFSC · </Text>{bank.ifsc}</Text> : null}
                {bank.upi_id ? <Text style={styles.bankLine}><Text style={styles.bankKey}>UPI · </Text>{bank.upi_id}</Text> : null}
                <Text style={[styles.hint, { marginTop: 6 }]}>Your payment goes directly to the platform admin. Service extends automatically on success.</Text>
              </View>
            </>
          ) : null}

          <View style={styles.summary}>
            <Text style={styles.summaryLabel}>Total to pay</Text>
            <Text style={styles.summaryAmt}>₹{finalPrice}</Text>
          </View>

          <TouchableOpacity testID="sub-pay" onPress={pay} disabled={paying} style={[styles.payBtn, paying && { opacity: 0.6 }]}>
            {paying ? <ActivityIndicator color="#fff" /> : (
              <>
                <Ionicons name="lock-closed" size={16} color="#fff" />
                <Text style={styles.payText}>
                  {data.payment_mode === 'razorpay' ? 'Pay with Razorpay' : `Pay ₹${finalPrice} securely`}
                </Text>
              </>
            )}
          </TouchableOpacity>
          <Text style={styles.hint}>
            {data.payment_mode === 'mock' ? 'Test mode · No real money is charged. Admin will switch to Razorpay soon.' : 'Secure payment · Powered by Razorpay.'}
          </Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.background },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: SPACING.lg },
  container: { padding: SPACING.lg, gap: SPACING.sm, paddingBottom: SPACING.xl * 2 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: SPACING.md },
  title: { fontSize: 18, fontWeight: '700', color: COLORS.primary },
  info: { fontSize: 14, color: COLORS.textMuted, textAlign: 'center' },
  section: { fontSize: 11, letterSpacing: 2, color: COLORS.textMuted, fontWeight: '800', marginTop: SPACING.md, marginBottom: 2 },
  hint: { fontSize: 11, color: COLORS.textMuted, fontStyle: 'italic', marginTop: 4 },
  input: { borderWidth: 1, borderColor: COLORS.border, borderRadius: RADIUS.input, padding: SPACING.sm, fontSize: 14, color: COLORS.textMain, backgroundColor: COLORS.surface },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  statusCard: { padding: SPACING.lg, borderRadius: RADIUS.card, gap: 4 },
  statusTxt: { fontSize: 10, letterSpacing: 2, fontWeight: '800' },
  statusBig: { fontSize: 32, fontWeight: '800', color: COLORS.primary },
  statusBigDanger: { fontSize: 20, fontWeight: '800', color: COLORS.statusDelayed },
  statusSmall: { fontSize: 14, color: COLORS.textMuted, fontWeight: '600' },
  statusWarn: { fontSize: 12, color: COLORS.statusDelayed, marginTop: 4 },
  planCard: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: COLORS.surface, borderRadius: RADIUS.card, padding: SPACING.md, borderWidth: 1, borderColor: COLORS.border },
  planCardActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  planLabel: { fontSize: 15, fontWeight: '700', color: COLORS.primary },
  planDesc: { fontSize: 11, color: COLORS.textMuted, marginTop: 2 },
  planPrice: { fontSize: 22, fontWeight: '800', color: COLORS.primary },
  planDisc: { fontSize: 10, color: COLORS.textMuted, marginTop: 2 },
  strike: { textDecorationLine: 'line-through' },
  applyBtn: { paddingHorizontal: 18, paddingVertical: 12, borderRadius: RADIUS.pill, backgroundColor: COLORS.primary },
  applyBtnText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  bankCard: { padding: SPACING.md, borderRadius: RADIUS.card, backgroundColor: COLORS.surfaceMuted, borderWidth: 1, borderColor: COLORS.border, gap: 4 },
  bankLine: { fontSize: 12, color: COLORS.textMain },
  bankKey: { color: COLORS.textMuted, fontSize: 11, fontWeight: '700', letterSpacing: 0.5 },
  summary: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: SPACING.md, backgroundColor: COLORS.surfaceMuted, borderRadius: RADIUS.card, marginTop: SPACING.md },
  summaryLabel: { fontSize: 13, color: COLORS.textMuted },
  summaryAmt: { fontSize: 24, fontWeight: '800', color: COLORS.primary },
  payBtn: { backgroundColor: COLORS.accent, borderRadius: RADIUS.pill, paddingVertical: 16, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8, marginTop: 4 },
  payText: { color: '#fff', fontSize: 16, fontWeight: '700' },
});
