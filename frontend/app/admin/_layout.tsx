import React from 'react';
import { Tabs } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { COLORS } from '../../theme';

/**
 * Simpler 3-tab admin bar:
 *   · Dashboard  — overview & KPIs
 *   · Live       — real-time client status grid
 *   · Menu       — hamburger-style list with every other admin destination
 *
 * All secondary screens (clients, customers, categories, subscription, tools, profile,
 * customer/[id], client/[id], stats/[metric]) stay reachable via router.push() from
 * the Dashboard quick-actions or the Menu screen. They are hidden from the tab bar
 * with `href: null`.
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
      <Tabs.Screen name="profile" options={hidden} />
    </Tabs>
  );
}
