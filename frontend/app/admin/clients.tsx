import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, FlatList, TouchableOpacity, TextInput, Alert, ActivityIndicator, RefreshControl } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { apiRequest, useAuth, BACKEND } from '../../auth';
import { COLORS, SPACING, RADIUS } from '../../theme';
import UserEditorModal, { AdminUserRecord } from '../../components/UserEditorModal';
import { downloadAdminCsv } from '../../utils/csvExport';

export default function AdminClientsScreen() {
  return <UserListScreen role="staff" headerTitle="Clients" headerSub="Service providers" createLabel="Add client" />;
}

export function UserListScreen({ role, headerTitle, headerSub, createLabel }: { role: 'customer' | 'staff'; headerTitle: string; headerSub: string; createLabel: string }) {
  const { token } = useAuth();
  const router = useRouter();
  const [users, setUsers] = useState<AdminUserRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [query, setQuery] = useState('');
  const [editorVisible, setEditorVisible] = useState(false);
  const [editorMode, setEditorMode] = useState<'create' | 'edit'>('create');
  const [editorInitial, setEditorInitial] = useState<AdminUserRecord | undefined>(undefined);

  const load = async (q = '') => {
    try {
      const qs = new URLSearchParams({ role });
      if (q) qs.set('q', q);
      const data = await apiRequest(`/admin/users?${qs.toString()}`, { method: 'GET' }, token);
      setUsers(data || []);
    } catch (e: any) {
      console.log('load users', e.message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useFocusEffect(useCallback(() => { load(query); }, [query]));

  const remove = (u: AdminUserRecord) => {
    Alert.alert('Delete user?', `This will remove ${u.name} permanently.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: async () => {
        try {
          await apiRequest(`/admin/users/${u.user_id}`, { method: 'DELETE' }, token);
          load(query);
        } catch (e: any) {
          Alert.alert('Error', e.message);
        }
      }},
    ]);
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.head}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>{headerTitle}</Text>
          <Text style={styles.sub}>{headerSub} · {users.length}</Text>
        </View>
        <TouchableOpacity
          style={styles.exportBtn}
          testID={`admin-export-${role}`}
          onPress={() => downloadAdminCsv(role === 'staff' ? 'clients' : 'customers', token, BACKEND)}
        >
          <Ionicons name="download-outline" size={16} color={COLORS.accent} />
          <Text style={styles.exportText}>Excel</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.addBtn}
          testID="admin-add-user"
          onPress={() => { setEditorMode('create'); setEditorInitial({ role }); setEditorVisible(true); }}
        >
          <Ionicons name="add" size={18} color="#fff" />
          <Text style={styles.addText}>{createLabel}</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.searchRow}>
        <Ionicons name="search-outline" size={16} color={COLORS.textMuted} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search name, email or phone"
          placeholderTextColor={COLORS.textMuted}
          style={styles.searchInput}
          autoCapitalize="none"
          onSubmitEditing={() => load(query)}
          returnKeyType="search"
        />
      </View>

      {loading ? (
        <View style={styles.center}><ActivityIndicator color={COLORS.primary} /></View>
      ) : (
        <FlatList
          data={users}
          keyExtractor={(u) => u.user_id!}
          contentContainerStyle={{ padding: SPACING.md, gap: SPACING.sm, paddingBottom: SPACING.xl * 2 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(query); }} />}
          ListEmptyComponent={<Text style={styles.empty}>No {role === 'staff' ? 'clients' : 'customers'} found.</Text>}
          renderItem={({ item }) => (
            <View style={styles.card}>
              <TouchableOpacity
                style={{ flex: 1, gap: 3 }}
                onPress={() => {
                  if (role === 'staff' && item.service_id) {
                    router.push(`/admin/client/${item.service_id}`);
                  } else if (role === 'customer' && item.user_id) {
                    router.push(`/admin/customer/${item.user_id}`);
                  }
                }}
                activeOpacity={0.6}
                testID={`admin-open-${role}-${item.user_id}`}
              >
                <Text style={styles.name}>{item.name}</Text>
                <Text style={styles.meta}>✉️ {item.email}</Text>
                {item.phone ? <Text style={styles.meta}>📞 {item.phone}</Text> : null}
                {item.address ? <Text style={styles.meta} numberOfLines={2}>📍 {item.address}</Text> : null}
                {role === 'staff' && (item as any).service_name ? (
                  <Text style={[styles.meta, { color: COLORS.accent }]}>
                    🏢 {(item as any).service_name} · {(item as any).service_category}
                  </Text>
                ) : null}
                <Text style={styles.count}>{item.appointment_count ?? 0} appointment(s) · Tap to open</Text>
              </TouchableOpacity>
              <View style={{ flexDirection: 'row', gap: 6 }}>
                <TouchableOpacity
                  style={styles.iconBtn}
                  onPress={() => { setEditorMode('edit'); setEditorInitial(item); setEditorVisible(true); }}
                >
                  <Ionicons name="create-outline" size={18} color={COLORS.accent} />
                </TouchableOpacity>
                <TouchableOpacity style={[styles.iconBtn, { backgroundColor: COLORS.statusDelayedBg }]} onPress={() => remove(item)}>
                  <Ionicons name="trash-outline" size={18} color={COLORS.statusDelayed} />
                </TouchableOpacity>
              </View>
            </View>
          )}
        />
      )}

      <UserEditorModal
        visible={editorVisible}
        mode={editorMode}
        initial={editorInitial}
        token={token}
        allowedRoles={['customer', 'staff']}
        onClose={() => setEditorVisible(false)}
        onSaved={() => load(query)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.background },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  head: { flexDirection: 'row', padding: SPACING.lg, gap: SPACING.sm, alignItems: 'center' },
  title: { fontSize: 22, fontWeight: '700', color: COLORS.primary },
  sub: { fontSize: 12, color: COLORS.textMuted, marginTop: 2 },
  addBtn: { flexDirection: 'row', gap: 6, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 999, backgroundColor: COLORS.primary, alignItems: 'center' },
  addText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  exportBtn: { flexDirection: 'row', gap: 4, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 999, borderWidth: 1, borderColor: COLORS.accent + '44', backgroundColor: COLORS.accent + '1A', alignItems: 'center' },
  exportText: { color: COLORS.accent, fontSize: 11, fontWeight: '700' },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: SPACING.lg, paddingHorizontal: 12, borderRadius: 10, backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border },
  searchInput: { flex: 1, paddingVertical: 10, fontSize: 14, color: COLORS.primary },
  empty: { textAlign: 'center', color: COLORS.textMuted, fontStyle: 'italic', marginTop: 60 },
  card: { flexDirection: 'row', alignItems: 'flex-start', padding: SPACING.md, borderRadius: RADIUS.card, backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border, gap: SPACING.sm },
  name: { fontSize: 15, fontWeight: '700', color: COLORS.primary },
  meta: { fontSize: 12, color: COLORS.textMuted },
  count: { fontSize: 11, color: COLORS.accent, fontWeight: '700', marginTop: 4 },
  iconBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: COLORS.surfaceMuted, alignItems: 'center', justifyContent: 'center' },
});
