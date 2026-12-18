import { useQuery } from '@tanstack/react-query';
import { type Href, useRouter } from 'expo-router';
import {
  Bike,
  LogIn,
  MapPin,
  ShieldCheck,
  ShoppingBag,
  UtensilsCrossed,
} from 'lucide-react-native';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { getCartApi } from '@/api/endpoints/cart.api';
import { useSocket } from '@/hooks/useSocket';
import { useAuthStore } from '@/store/useAuthStore';
import { useCartUiStore } from '@/store/useCartUiStore';
import { FONTS, useAppTheme } from '@/theme/colors';

export function ClientHeader() {
  const router = useRouter();
  const colors = useAppTheme();
  const { user, isAuthenticated } = useAuthStore();
  const activeAddressLabel = useCartUiStore((s) => s.activeAddressLabel);
  const { connected: socketConnected } = useSocket({ playRiderAlerts: false });

  const { data: cart } = useQuery({
    queryKey: ['cart'],
    queryFn: getCartApi,
    enabled: isAuthenticated,
  });

  const cartItemCount = isAuthenticated
    ? (cart?.items?.reduce((sum, item) => sum + item.quantity, 0) ?? 0)
    : 0;

  return (
    <View style={styles.outerWrap}>
      <View
        style={[
          styles.navbar,
          {
            backgroundColor: colors.surface,
            borderColor: colors.border,
          },
        ]}
      >
        {/* Logo DeliveryPro */}
        <Pressable
          onPress={() => router.navigate('/(client)')}
          style={styles.brandRow}
        >
          <View style={[styles.logoBox, { backgroundColor: colors.primary }]}>
            <UtensilsCrossed size={17} color="#FFFFFF" strokeWidth={2.2} />
          </View>
          <Text style={[styles.brandText, { color: colors.text }]}>
            Delivery<Text style={{ color: colors.primary }}>Pro</Text>
          </Text>
        </Pressable>

        {/* Acciones Derecha */}
        <View style={styles.rightRow}>
          {isAuthenticated ? (
            <View
              style={[
                styles.socketDot,
                {
                  backgroundColor: socketConnected ? '#10B981' : '#94A3B8',
                },
              ]}
            />
          ) : null}

          {isAuthenticated && user?.role === 'ADMIN' ? (
            <Pressable
              onPress={() => router.push('/admin' as Href)}
              style={[
                styles.riderBtn,
                {
                  backgroundColor: colors.primarySoft,
                  borderColor: colors.primaryBorder,
                },
              ]}
            >
              <ShieldCheck size={14} color={colors.primary} strokeWidth={2.2} />
              <Text style={[styles.riderText, { color: colors.primaryText }]}>
                Admin
              </Text>
            </Pressable>
          ) : null}

          {isAuthenticated && user?.role === 'DELIVERY' ? (
            <Pressable
              onPress={() => router.push('/(delivery)')}
              style={[
                styles.riderBtn,
                {
                  backgroundColor: colors.secondarySoft,
                  borderColor: colors.secondaryBorder,
                },
              ]}
            >
              <Bike size={14} color={colors.secondary} strokeWidth={2.2} />
              <Text style={[styles.riderText, { color: colors.secondary }]}>
                Rider
              </Text>
            </Pressable>
          ) : null}

          {!isAuthenticated ? (
            <Pressable
              onPress={() => router.push('/(auth)/login')}
              style={[
                styles.loginBtn,
                {
                  borderColor: colors.borderStrong,
                  backgroundColor: colors.surfaceMuted,
                },
              ]}
            >
              <LogIn size={14} color={colors.text} strokeWidth={2} />
              <Text style={[styles.loginText, { color: colors.text }]}>
                Ingresar
              </Text>
            </Pressable>
          ) : null}

          <Pressable
            onPress={() => router.navigate('/(client)/cart')}
            style={[styles.cartBtn, { backgroundColor: colors.primary }]}
          >
            <ShoppingBag size={15} color="#FFFFFF" strokeWidth={2.2} />
            <View style={styles.cartBadge}>
              <Text style={styles.cartBadgeText}>{cartItemCount}</Text>
            </View>
          </Pressable>
        </View>
      </View>

      {/* Barra compacta clicable de Dirección Activa */}
      <Pressable
        onPress={() =>
          isAuthenticated
            ? router.push('/addresses')
            : router.push('/(auth)/login')
        }
        style={[
          styles.addressPill,
          {
            backgroundColor: colors.surface,
            borderColor: colors.border,
          },
        ]}
      >
        <MapPin size={13} color={colors.primary} strokeWidth={2.2} />
        <Text
          numberOfLines={1}
          style={[styles.addressText, { color: colors.textSecondary }]}
        >
          {activeAddressLabel}
        </Text>
        <Text style={[styles.changeText, { color: colors.primary }]}>
          Cambiar
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  outerWrap: {
    paddingHorizontal: 14,
    paddingTop: 4,
    paddingBottom: 4,
    gap: 5,
  },
  navbar: {
    height: 50,
    borderRadius: 15,
    borderWidth: 1,
    paddingHorizontal: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    shadowColor: '#0F172A',
    shadowOpacity: 0.05,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  logoBox: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandText: {
    fontFamily: FONTS.heading,
    fontSize: 16.5,
  },
  rightRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  socketDot: {
    width: 7,
    height: 7,
    borderRadius: 99,
  },
  riderBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    height: 32,
    paddingHorizontal: 9,
    borderRadius: 10,
    borderWidth: 1,
  },
  riderText: {
    fontFamily: FONTS.sansBold,
    fontSize: 11.5,
  },
  loginBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    height: 32,
    paddingHorizontal: 9,
    borderRadius: 10,
    borderWidth: 1,
  },
  loginText: {
    fontFamily: FONTS.sansSemi,
    fontSize: 11.5,
  },
  cartBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    height: 34,
    paddingHorizontal: 10,
    borderRadius: 11,
  },
  cartBadge: {
    minWidth: 19,
    height: 19,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.25)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 5,
  },
  cartBadgeText: {
    color: '#FFFFFF',
    fontFamily: FONTS.sansBold,
    fontSize: 11,
  },
  addressPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: 11,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  addressText: {
    flex: 1,
    fontFamily: FONTS.sansMedium,
    fontSize: 12,
  },
  changeText: {
    fontFamily: FONTS.sansBold,
    fontSize: 11.5,
  },
});
