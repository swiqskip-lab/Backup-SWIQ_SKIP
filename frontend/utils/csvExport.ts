import { Platform, Alert, Linking } from 'react-native';

/**
 * Universal CSV download helper for the admin panel.
 * - Web: fetches with Bearer token → blob → triggers browser download.
 * - Native (iOS/Android): fetches + opens a data:text/csv link (Excel / Numbers
 *   will offer to open it; otherwise shows an alert with the first 500 chars).
 */
export async function downloadAdminCsv(
  kind: string,
  token: string | null,
  backendBase: string,
  extraQuery?: string,
): Promise<void> {
  try {
    const qs = extraQuery ? `?${extraQuery}` : '';
    const url = `${backendBase}/api/admin/export/${kind}.csv${qs}`;
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);

    if (Platform.OS === 'web') {
      const blob = await res.blob();
      // @ts-ignore
      const href = window.URL.createObjectURL(blob);
      // @ts-ignore
      const a = document.createElement('a');
      a.href = href;
      a.download = `${kind}.csv`;
      // @ts-ignore
      document.body.appendChild(a);
      a.click();
      // @ts-ignore
      a.remove();
      // @ts-ignore
      window.URL.revokeObjectURL(href);
    } else {
      const text = await res.text();
      const dataUri = `data:text/csv;charset=utf-8,${encodeURIComponent(text)}`;
      Linking.openURL(dataUri).catch(() =>
        Alert.alert('Copy this CSV', text.slice(0, 500) + '…'),
      );
    }
  } catch (e: any) {
    Alert.alert('Export failed', e?.message || 'Unknown error');
  }
}
