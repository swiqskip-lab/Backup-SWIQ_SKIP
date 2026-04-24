import React from 'react';
import { Tabs } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { COLORS } from '../../theme';

/**
 * Simpler 4-tab admin bar:
 *   · Dashboard  — overview & KPIs
 *   · Live       — real-time client status grid
 *   · Profile    — admin account
 *   · Menu       — hamburger-style list with the remaining admin destinations
 *
 * Secondary screens (clients, customers, categories, subscription, tools,
 * customer/[id], client/[id], stats/[metric]) stay reachable via router.push()
 * from the Dashboard quick-actions or the Menu screen. They are hidden from the
 * tab bar with `href: null`.
 */
export default function AdminLayout() {
  const hidden = { href: null as any };
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarStyle: {
          backgroundColor: COLORS.surface,
          borderTopColor: COLORS.border,
          height: 68,
          paddingBottom: 10,
          paddingTop: 8,
        },
        tabBarActiveTintColor: COLORS.accent,
        tabBarInactiveTintColor: COLORS.textMuted,
        tabBarLabelStyle: { fontSize: 11, fontWeight: '700', letterSpacing: 0.4 },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Dashboard',
          tabBarIcon: ({ color, size }) => <Ionicons name="speedometer-outline" size={size} color={color} />,
        }}
      />
      <Tabs.Screen
        name="live"
        options={{
          title: 'Live',
          tabBarIcon: ({ color, size }) => <Ionicons name="pulse-outline" size={size} color={color} />,
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: 'Profile',
          tabBarIcon: ({ color, size }) => <Ionicons name="shield-checkmark-outline" size={size} color={color} />,
        }}
      />
      <Tabs.Screen
        name="menu"
        options={{
          title: 'Menu',
          tabBarIcon: ({ color, size }) => <Ionicons name="menu-outline" size={size + 2} color={color} />,
        }}
      />

      {/* Hidden from the tab bar — reachable only via router.push */}
      <Tabs.Screen name="clients" options={hidden} />
      <Tabs.Screen name="customers" options={hidden} />
      <Tabs.Screen name="categories" options={hidden} />
      <Tabs.Screen name="subscription" options={hidden} />
      <Tabs.Screen name="tools" options={hidden} />
      <Tabs.Screen name="growth" options={hidden} />
      {/* Nested folder routes — hide their auto-registered tab entries */}
      <Tabs.Screen name="client/[id]" options={hidden} />
      <Tabs.Screen name="customer/[id]" options={hidden} />
      <Tabs.Screen name="stats/[metric]" options={hidden} />
    </Tabs>
  );
}
