import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  Platform,
  TextInput,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useFocusEffect } from 'expo-router';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { Ionicons } from '@expo/vector-icons';
import { apiRequest, useAuth } from '../../auth';
import { COLORS, SPACING, RADIUS } from '../../theme';

export default function ScanScreen() {
  const router = useRouter();
  const { token } = useAuth();
  const [permission, requestPermission] = useCameraPermissions();
  const [scanned, setScanned] = useState(false);
  const [resolving, setResolving] = useState(false);
  const [manualCode, setManualCode] = useState('');
  const [manualMode, setManualMode] = useState(Platform.OS === 'web');
  const scannedRef = useRef(false);

  // Reset scanned state every time the tab becomes focused
  useFocusEffect(
    useCallback(() => {
      setScanned(false);
      scannedRef.current = false;
      setResolving(false);
      setManualCode('');
      return () => {};
    }, [])
  );

  useEffect(() => {
    if (!permission) return;
    if (!permission.granted && permission.canAskAgain && Platform.OS !== 'web') {
      requestPermission();
    }
  }, [permission, requestPermission]);

  const resolveAndGo = async (raw: string) => {
    // A QR may encode either the client_code directly ("ABC123"),
    // or a share URL containing `data=ABC123` (see service/[id].tsx share),
    // or a URL ending in /service/<id>.
    const code = extractCode(raw);
    if (!code) {
      Alert.alert('Unrecognized code', 'This QR does not look like a SWIQ provider code.');
      setScanned(false);
      scannedRef.current = false;
      return;
    }
    setResolving(true);
    try {
      // Try as client_code first
      const svc = await apiRequest(`/services/by-code/${encodeURIComponent(code.toUpperCase())}`, { method: 'GET' }, token);
      if (svc?.service_id) {
        router.push(`/service/${svc.service_id}`);
        return;
      }
    } catch {
      // fall through
    }
    // Fall back: maybe it's a raw service_id
    try {
      const svc = await apiRequest(`/services/${encodeURIComponent(code)}`, { method: 'GET' }, token);
      if (svc?.service_id) {
        router.push(`/service/${svc.service_id}`);
        return;
      }
    } catch {}
    setResolving(false);
    setScanned(false);
    scannedRef.current = false;
    Alert.alert('Not found', `No provider matches code "${code}".`);
  };

  const onScanned = ({ data }: { data: string }) => {
    if (scannedRef.current) return;
    scannedRef.current = true;
    setScanned(true);
    resolveAndGo(data);
  };

  if (Platform.OS !== 'web' && !permission) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.center}><ActivityIndicator color={COLORS.primary} size="large" /></View>
      </SafeAreaView>
    );
  }

  const cameraAllowed = Platform.OS !== 'web' && permission?.granted;

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <Text style={styles.title}>Scan provider QR</Text>
        <Text style={styles.sub}>Point your camera at a SWIQ QR code to open the provider profile instantly.</Text>
      </View>

      <View style={styles.viewfinderWrap}>
        {cameraAllowed && !manualMode ? (
          <>
            <CameraView
              style={StyleSheet.absoluteFill}
              facing="back"
              onBarcodeScanned={scanned ? undefined : onScanned}
              barcodeScannerSettings={{ barcodeTypes: ['qr', 'ean13', 'code128'] }}
            />
            <View pointerEvents="none" style={styles.overlay}>
              <View style={styles.frame}>
                <View style={[styles.corner, styles.cornerTL]} />
                <View style={[styles.corner, styles.cornerTR]} />
                <View style={[styles.corner, styles.cornerBL]} />
                <View style={[styles.corner, styles.cornerBR]} />
              </View>
              {resolving ? (
                <View style={styles.statusPill}>
                  <ActivityIndicator color="#fff" />
                  <Text style={styles.statusText}>Opening provider…</Text>
                </View>
              ) : (
                <Text style={styles.hintText}>Align the QR inside the frame</Text>
              )}
            </View>
          </>
        ) : (
          <View style={styles.permBox}>
            <Ionicons
              name={Platform.OS === 'web' ? 'globe-outline' : 'camera-outline'}
              size={56}
              color={COLORS.textMuted}
            />
            <Text style={styles.permTitle}>
              {Platform.OS === 'web' ? 'Camera scanning on mobile' : 'Camera access needed'}
            </Text>
            <Text style={styles.permSub}>
              {Platform.OS === 'web'
                ? 'QR scanning uses the device camera — please try this from the Expo Go app or a native build.'
                : 'Allow camera access to scan a provider QR code. You can also enter the 6-char code manually below.'}
            </Text>
            {Platform.OS !== 'web' && !permission?.granted ? (
              <TouchableOpacity style={styles.permBtn} onPress={requestPermission}>
                <Ionicons name="camera" size={16} color="#fff" />
                <Text style={styles.permBtnText}>Allow camera</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        )}
      </View>

      <View style={styles.manualCard}>
        <Text style={styles.manualLabel}>OR ENTER CODE MANUALLY</Text>
        <View style={styles.manualRow}>
          <TextInput
            testID="scan-manual-code"
            value={manualCode}
            onChangeText={(t) => setManualCode(t.toUpperCase())}
            placeholder="e.g. CLI12A"
            placeholderTextColor={COLORS.textMuted}
            autoCapitalize="characters"
            autoCorrect={false}
            maxLength={12}
            style={styles.manualInput}
          />
          <TouchableOpacity
            testID="scan-manual-go"
            style={[styles.goBtn, !manualCode.trim() && { opacity: 0.5 }]}
            disabled={!manualCode.trim() || resolving}
            onPress={() => resolveAndGo(manualCode.trim())}
          >
            {resolving ? <ActivityIndicator color="#fff" /> : (
              <>
                <Ionicons name="arrow-forward" size={16} color="#fff" />
                <Text style={styles.goText}>Go</Text>
              </>
            )}
          </TouchableOpacity>
        </View>
        {cameraAllowed ? (
          <TouchableOpacity onPress={() => setManualMode((v) => !v)} style={styles.toggleRow}>
            <Ionicons name={manualMode ? 'scan-outline' : 'keypad-outline'} size={14} color={COLORS.accent} />
            <Text style={styles.toggleText}>{manualMode ? 'Use camera instead' : 'Enter code manually'}</Text>
          </TouchableOpacity>
        ) : null}
      </View>
    </SafeAreaView>
  );
}

function extractCode(raw: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  // If it's a URL with ?data=CODE (qrserver share link)
  try {
    const u = new URL(trimmed);
    const data = u.searchParams.get('data');
    if (data) return data;
    // /service/<id>
    const m = u.pathname.match(/\/service\/([^\/?#]+)/);
    if (m) return m[1];
  } catch {}
  // otherwise assume it's the raw code
  if (/^[A-Za-z0-9_\-]{3,32}$/.test(trimmed)) return trimmed;
  return null;
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.background },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  header: { padding: SPACING.lg, paddingBottom: SPACING.sm },
  title: { fontSize: 22, fontWeight: '600', color: COLORS.primary, letterSpacing: -0.3 },
  sub: { fontSize: 13, color: COLORS.textMuted, marginTop: 6 },
  viewfinderWrap: {
    margin: SPACING.lg, marginTop: SPACING.sm,
    aspectRatio: 1,
    backgroundColor: '#000',
    borderRadius: RADIUS.card,
    overflow: 'hidden',
    alignItems: 'center', justifyContent: 'center',
    borderWidth: 1, borderColor: COLORS.border,
  },
  overlay: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center' },
  frame: {
    width: '72%', aspectRatio: 1,
    position: 'relative',
  },
  corner: {
    position: 'absolute', width: 32, height: 32,
    borderColor: '#fff',
  },
  cornerTL: { top: 0, left: 0, borderTopWidth: 4, borderLeftWidth: 4, borderTopLeftRadius: 8 },
  cornerTR: { top: 0, right: 0, borderTopWidth: 4, borderRightWidth: 4, borderTopRightRadius: 8 },
  cornerBL: { bottom: 0, left: 0, borderBottomWidth: 4, borderLeftWidth: 4, borderBottomLeftRadius: 8 },
  cornerBR: { bottom: 0, right: 0, borderBottomWidth: 4, borderRightWidth: 4, borderBottomRightRadius: 8 },
  hintText: {
    position: 'absolute', bottom: 20, color: '#fff',
    fontSize: 12, fontWeight: '500', letterSpacing: 1,
    backgroundColor: 'rgba(0,0,0,0.4)',
    paddingHorizontal: 12, paddingVertical: 6, borderRadius: RADIUS.pill,
  },
  statusPill: {
    position: 'absolute', bottom: 20,
    flexDirection: 'row', alignItems: 'center', gap: 8,
    paddingHorizontal: 14, paddingVertical: 8, borderRadius: RADIUS.pill,
    backgroundColor: 'rgba(0,0,0,0.6)',
  },
  statusText: { color: '#fff', fontSize: 12, fontWeight: '600' },
  permBox: { padding: SPACING.lg, alignItems: 'center', justifyContent: 'center', gap: 10, maxWidth: 280 },
  permTitle: { fontSize: 16, fontWeight: '600', color: '#fff' },
  permSub: { fontSize: 13, color: '#bbb', textAlign: 'center', lineHeight: 19 },
  permBtn: {
    marginTop: 8, flexDirection: 'row', alignItems: 'center', gap: 6,
    paddingHorizontal: 16, paddingVertical: 10,
    borderRadius: RADIUS.pill, backgroundColor: COLORS.primary,
  },
  permBtnText: { color: '#fff', fontWeight: '600', fontSize: 13 },
  manualCard: {
    marginHorizontal: SPACING.lg, marginTop: SPACING.sm,
    padding: SPACING.md, borderRadius: RADIUS.card,
    backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border, gap: SPACING.sm,
  },
  manualLabel: { fontSize: 10, letterSpacing: 1.5, color: COLORS.textMuted, fontWeight: '700' },
  manualRow: { flexDirection: 'row', gap: SPACING.sm, alignItems: 'center' },
  manualInput: {
    flex: 1, paddingHorizontal: SPACING.md, paddingVertical: 12,
    borderRadius: RADIUS.input, borderWidth: 1, borderColor: COLORS.border,
    fontSize: 16, letterSpacing: 2, fontWeight: '700',
    color: COLORS.primary, backgroundColor: COLORS.surfaceMuted,
  },
  goBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    paddingHorizontal: 18, paddingVertical: 12,
    borderRadius: RADIUS.pill, backgroundColor: COLORS.primary,
  },
  goText: { color: '#fff', fontWeight: '700', fontSize: 13 },
  toggleRow: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'center', paddingVertical: 6 },
  toggleText: { color: COLORS.accent, fontSize: 12, fontWeight: '600' },
});
