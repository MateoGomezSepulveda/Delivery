import { useQueryClient } from '@tanstack/react-query';
import { Redirect, Tabs, useRouter } from 'expo-router';
import {
  ClipboardList,
  FolderKanban,
  LogOut,
  Package,
  ShieldCheck,
  Store,
  Tag,
  Users,
} from 'lucide-react-native';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import {
  SafeAreaView,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';
import { useAuthStore } from '@/store/useAuthStore';
import { toast } from '@/store/useToastStore';
import { FONTS, useAppTheme } from '@/theme/colors';

export default function AdminTabsLayout() {
  const router = useRouter();
  const colors = useAppTheme();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const { user, isAuthenticated, logout } = useAuthStore();

  if (!isAuthenticated) {
    return <Redirect href="/(auth)/login" />;
  }

  if (user?.role !== 'ADMIN') {
    return <Redirect href="/(client)" />;
  }

  const handleLogout = async () => {
    await logout();
    queryClient.clear();
    toast.info('Sesión cerrada');
    router.replace('/(auth)/login');
  };

  return (
    <SafeAreaView
      edges={['top']}
      style={[styles.safe, { backgroundColor: colors.bg }]}
    >
      {/* Cabecera compacta Admin */}
      <View
        style={[
          styles.header,
          { backgroundColor: colors.surface, borderBottomColor: colors.border },
        ]}
      >
        <View style={styles.brandLeft}>
          <View
            style={[styles.brandIcon, { backgroundColor: colors.primarySoft }]}
          >
            <ShieldCheck size={19} color={colors.primary} strokeWidth={2.2} />
          </View>
          <View style={{ flex: 1 }}>
            <Text numberOfLines={1} style={[styles.title, { color: colors.text }]}>
              Panel Admin
            </Text>
            <Text
              numberOfLines={1}
              style={[styles.subtitle, { color: colors.textSecondary }]}
            >
              {user.name} · Gestión Operativa
            </Text>
          </View>
        </View>

        <View style={styles.headerActions}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Ir al catálogo de tienda"
            onPress={() => router.push('/(client)')}
            style={[
              styles.storeBtn,
              {
                backgroundColor: colors.surfaceMuted,
                borderColor: colors.borderStrong,
              },
            ]}
          >
            <Store size={14} color={colors.text} strokeWidth={2.1} />
            <Text style={[styles.storeText, { color: colors.text }]}>
              Tienda
            </Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Cerrar sesión"
            onPress={() => void handleLogout()}
            style={[
              styles.logoutBtn,
              {
                backgroundColor: colors.dangerSoft,
                borderColor: colors.dangerBorder,
              },
            ]}
          >
            <LogOut size={15} color={colors.danger} strokeWidth={2.2} />
          </Pressable>
        </View>
      </View>

      <View style={styles.content}>
        <Tabs
          screenOptions={{
            headerShown: false,
            tabBarActiveTintColor: colors.primary,
            tabBarInactiveTintColor: colors.textMuted,
            tabBarLabelStyle: {
              fontFamily: FONTS.sansSemi,
              fontSize: 10.5,
              marginBottom: 4,
            },
            tabBarStyle: {
              backgroundColor: colors.surface,
              borderTopColor: colors.border,
              borderTopWidth: 1,
              height: 62 + insets.bottom,
              paddingTop: 6,
              paddingBottom: Math.max(6, insets.bottom),
            },
          }}
        >
          <Tabs.Screen
            name="index"
            options={{
              title: 'Pedidos',
              tabBarIcon: ({ color, size }) => (
                <ClipboardList size={size - 3} color={color} strokeWidth={2.1} />
              ),
            }}
          />
          <Tabs.Screen
            name="products"
            options={{
              title: 'Productos',
              tabBarIcon: ({ color, size }) => (
                <Package size={size - 3} color={color} strokeWidth={2.1} />
              ),
            }}
          />
          <Tabs.Screen
            name="categories"
            options={{
              title: 'Categorías',
              tabBarIcon: ({ color, size }) => (
                <FolderKanban size={size - 3} color={color} strokeWidth={2.1} />
              ),
            }}
          />
          <Tabs.Screen
            name="coupons"
            options={{
              title: 'Cupones',
              tabBarIcon: ({ color, size }) => (
                <Tag size={size - 3} color={color} strokeWidth={2.1} />
              ),
            }}
          />
          <Tabs.Screen
            name="users"
            options={{
              title: 'Usuarios',
              tabBarIcon: ({ color, size }) => (
                <Users size={size - 3} color={color} strokeWidth={2.1} />
              ),
            }}
          />
        </Tabs>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  content: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  brandLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  brandIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontFamily: FONTS.heading,
    fontSize: 16.5,
  },
  subtitle: {
    fontFamily: FONTS.sans,
    fontSize: 11.5,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  storeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 11,
    borderWidth: 1,
  },
  storeText: {
    fontFamily: FONTS.sansBold,
    fontSize: 12,
  },
  logoutBtn: {
    width: 34,
    height: 34,
    borderRadius: 11,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
