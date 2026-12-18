import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as Linking from 'expo-linking';
import { useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import {
  ArrowLeft,
  Banknote,
  Bike,
  CheckCircle2,
  CreditCard,
  Lock,
  MapPin,
  Phone,
  Plus,
  ShieldCheck,
  ShoppingBag,
  Truck,
} from 'lucide-react-native';
import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { extractErrorMessage } from '@/api/axios.client';
import { getMyAddressesApi } from '@/api/endpoints/addresses.api';
import { getCartApi } from '@/api/endpoints/cart.api';
import {
  createOrderApi,
  getPaymentMethodsApi,
  payOrderApi,
} from '@/api/endpoints/orders.api';
import { updateUserApi } from '@/api/endpoints/users.api';
import { CouponBox } from '@/components/cart/CouponBox';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Input } from '@/components/ui/Input';
import { Skeleton } from '@/components/ui/Skeleton';
import { useDeliveryFee } from '@/hooks/useDeliveryFee';
import { useRiderDiscountQuota } from '@/hooks/useRiderDiscountQuota';
import { useAuthStore } from '@/store/useAuthStore';
import {
  DEFAULT_ADDRESS_LABEL,
  useCartUiStore,
} from '@/store/useCartUiStore';
import { toast } from '@/store/useToastStore';
import { FONTS, useAppTheme } from '@/theme/colors';
import type { Product } from '@/types/catalog.types';
import type { Address, PaymentMethod } from '@/types/order.types';
import { evaluateAppliedCoupon } from '@/utils/coupon';
import { formatCurrency } from '@/utils/formatters';
import { validatePhoneNumber } from '@/utils/phone';

function formatAddressString(addr: Address): string {
  const parts = [
    `${addr.title}: ${addr.street}`,
    addr.city,
    addr.state,
    addr.deliveryInstructions ? `(${addr.deliveryInstructions})` : '',
  ].filter(Boolean);
  return parts.join(', ');
}

function getQuickCashDenominations(total: number): number[] {
  if (total <= 0) return [];
  const candidates = [
    total,
    Math.ceil(total / 10000) * 10000,
    Math.ceil(total / 20000) * 20000,
    Math.ceil(total / 50000) * 50000,
    50000,
    100000,
    200000,
  ].filter((v) => v >= total);

  return Array.from(new Set(candidates))
    .sort((a, b) => a - b)
    .slice(0, 4);
}

function openExternalPaymentUrlOnWeb(url: string): boolean {
  const g = globalThis as unknown as {
    window?: { location?: { href: string } };
  };
  if (g.window?.location) {
    g.window.location.href = url;
    return true;
  }
  return false;
}

export default function CheckoutScreen() {
  const router = useRouter();
  const colors = useAppTheme();
  const queryClient = useQueryClient();
  const { user, isAuthenticated, updateUserState } = useAuthStore();
  const {
    selectedAddress,
    activeAddressLabel,
    setSelectedAddress,
    appliedCoupon,
    setAppliedCoupon,
  } = useCartUiStore();

  const [selectedAddressId, setSelectedAddressId] = useState<string | null>(
    selectedAddress?._id ?? null,
  );
  const [customAddress, setCustomAddress] = useState(
    selectedAddress ? formatAddressString(selectedAddress) : '',
  );
  const [paymentMethod, setPaymentMethod] =
    useState<PaymentMethod>('MERCADOPAGO');
  const [cashAmountInput, setCashAmountInput] = useState('');
  const [inlinePhone, setInlinePhone] = useState(user?.phone ?? '');
  const [inlinePhoneError, setInlinePhoneError] = useState<
    string | undefined
  >();
  const [savingPhone, setSavingPhone] = useState(false);
  const [processingMp, setProcessingMp] = useState(false);
  const [orderSubmitted, setOrderSubmitted] = useState(false);

  const hasValidPhone = Boolean(user?.phone?.trim());

  const { data: cart, isLoading: loadingCart } = useQuery({
    queryKey: ['cart'],
    queryFn: getCartApi,
    enabled: isAuthenticated,
  });

  const { data: addresses = [], isLoading: loadingAddresses } = useQuery({
    queryKey: ['addresses'],
    queryFn: getMyAddressesApi,
    enabled: isAuthenticated,
  });

  const { data: paymentMethods } = useQuery({
    queryKey: ['payment-methods'],
    queryFn: async () => {
      try {
        return await getPaymentMethodsApi();
      } catch {
        return {
          mercadopago: { enabled: true, mode: 'production' as const },
          cashOnDelivery: { enabled: true },
        };
      }
    },
    staleTime: 5 * 60 * 1000,
    retry: false,
  });

  const isMercadoPagoEnabled = paymentMethods?.mercadopago?.enabled ?? true;

  useEffect(() => {
    if (!isMercadoPagoEnabled && paymentMethod === 'MERCADOPAGO') {
      setPaymentMethod('CASH_ON_DELIVERY');
    }
  }, [isMercadoPagoEnabled, paymentMethod]);

  useEffect(() => {
    setInlinePhone(user?.phone ?? '');
  }, [user?.phone]);

  useEffect(() => {
    if (selectedAddress) {
      setSelectedAddressId(selectedAddress._id);
      setCustomAddress(formatAddressString(selectedAddress));
    }
  }, [selectedAddress]);

  useEffect(() => {
    if (addresses.length > 0 && !selectedAddressId) {
      const def = addresses.find((a) => a.isDefault) ?? addresses[0];
      setSelectedAddressId(def._id);
      setCustomAddress(formatAddressString(def));
      setSelectedAddress(def);
    } else if (
      addresses.length === 0 &&
      !customAddress &&
      activeAddressLabel &&
      activeAddressLabel !== DEFAULT_ADDRESS_LABEL
    ) {
      setCustomAddress(activeAddressLabel);
    }
  }, [
    activeAddressLabel,
    addresses,
    customAddress,
    selectedAddressId,
    setSelectedAddress,
  ]);

  const handleSelectAddress = (addr: Address) => {
    setSelectedAddressId(addr._id);
    setCustomAddress(formatAddressString(addr));
    setSelectedAddress(addr);
  };

  const items = cart?.items ?? [];
  const subtotal = items.reduce((s, i) => s + i.price * i.quantity, 0);

  const { deliveryFee } = useDeliveryFee({
    address: customAddress || activeAddressLabel,
    subtotal,
    enabled: isAuthenticated && items.length > 0,
  });

  const { data: riderQuota } = useRiderDiscountQuota();
  const isRider = user?.role === 'DELIVERY';
  const riderDiscount =
    isRider && riderQuota?.eligible && subtotal > 0
      ? Math.round((subtotal * (riderQuota.discountPercent || 10)) / 100)
      : 0;

  const couponEval = evaluateAppliedCoupon(
    appliedCoupon,
    subtotal,
    riderDiscount,
  );
  const couponDiscount = couponEval.discountAmount;

  const appliedDeliveryFee = items.length > 0 ? deliveryFee : 0;
  const finalTotal = Math.max(
    0,
    subtotal - riderDiscount - couponDiscount + appliedDeliveryFee,
  );

  const quickDenominations = useMemo(
    () => getQuickCashDenominations(finalTotal),
    [finalTotal],
  );

  const parsedCashAmount = useMemo(() => {
    if (!cashAmountInput.trim()) return undefined;
    const numeric = Number(cashAmountInput.replace(/\D/g, ''));
    return Number.isFinite(numeric) ? numeric : undefined;
  }, [cashAmountInput]);

  const cashInputError =
    paymentMethod === 'CASH_ON_DELIVERY' &&
    parsedCashAmount !== undefined &&
    parsedCashAmount < finalTotal
      ? `El monto debe ser igual o mayor a ${formatCurrency(finalTotal)}.`
      : undefined;

  const estimatedChange =
    paymentMethod === 'CASH_ON_DELIVERY' &&
    parsedCashAmount !== undefined &&
    parsedCashAmount >= finalTotal
      ? parsedCashAmount - finalTotal
      : 0;

  const handleSaveInlinePhone = async () => {
    if (!user) return;
    const err = validatePhoneNumber(inlinePhone);
    if (err) {
      setInlinePhoneError(err);
      return;
    }
    setInlinePhoneError(undefined);
    setSavingPhone(true);
    try {
      const updated = await updateUserApi(user._id, {
        phone: inlinePhone.trim(),
      });
      updateUserState({
        phone: updated.phone || inlinePhone.trim(),
        isPhoneVerified: updated.isPhoneVerified,
      });
      toast.success('Número de celular guardado', {
        description: 'Ya puedes confirmar tu pedido.',
      });
    } catch (error) {
      toast.error('No se pudo guardar el celular', {
        description: extractErrorMessage(error),
      });
    } finally {
      setSavingPhone(false);
    }
  };

  const orderMutation = useMutation({
    mutationFn: () =>
      createOrderApi({
        address: customAddress.trim(),
        ...(couponEval.eligible && appliedCoupon?.code
          ? { couponCode: appliedCoupon.code }
          : {}),
        paymentMethod,
        ...(paymentMethod === 'CASH_ON_DELIVERY' &&
        parsedCashAmount !== undefined
          ? { cashAmountGiven: parsedCashAmount }
          : {}),
      }),
    onSuccess: async (order) => {
      setOrderSubmitted(true);
      setAppliedCoupon(null);
      void queryClient.invalidateQueries({ queryKey: ['cart'] });
      void queryClient.invalidateQueries({ queryKey: ['my-orders'] });
      void queryClient.invalidateQueries({ queryKey: ['rider-discount-quota'] });
      void queryClient.invalidateQueries({ queryKey: ['products'] });

      const shortId = order._id.slice(-6).toUpperCase();

      if (paymentMethod === 'MERCADOPAGO') {
        toast.success('¡Pedido creado con éxito!', {
          description: `Orden #${shortId} registrada. Conectando con MercadoPago...`,
        });
        setProcessingMp(true);
        try {
          const mobileReturnUrl =
            Platform.OS === 'web' ? undefined : Linking.createURL('payments');
          const payRes = await payOrderApi(
            order._id,
            Platform.OS === 'web'
              ? { platform: 'web' }
              : { platform: 'mobile', returnUrl: mobileReturnUrl },
          );
          if (payRes.paymentUrl) {
            if (Platform.OS === 'web') {
              if (openExternalPaymentUrlOnWeb(payRes.paymentUrl)) {
                return;
              }
            }
            const authRes = await WebBrowser.openAuthSessionAsync(
              payRes.paymentUrl,
              mobileReturnUrl ?? 'deliverypro://payments',
            );
            if (authRes.type === 'success' && authRes.url) {
              const parsed = Linking.parse(authRes.url);
              const pathParts = (parsed.path ?? '').split('/').filter(Boolean);
              const outcome = pathParts[pathParts.length - 1] || 'success';
              const q = (parsed.queryParams ?? {}) as Record<string, string>;
              router.replace({
                pathname: '/payments/[status]',
                params: {
                  status: outcome,
                  external_reference: q.external_reference || order._id,
                  payment_id: q.payment_id || q.collection_id || '',
                },
              });
              return;
            }
            toast.info('Revisa el estado de tu pago en el detalle del pedido');
          }
        } catch (err) {
          toast.warning(
            'Pedido guardado, pero no se pudo abrir MercadoPago',
            {
              description: `${extractErrorMessage(err)}. Te llevamos al detalle del pedido para reintentar el pago.`,
            },
          );
        } finally {
          setProcessingMp(false);
        }
      } else {
        toast.success('¡Pedido creado con éxito!', {
          description: `Orden #${shortId} confirmada para pago en efectivo contraentrega.`,
        });
      }

      router.replace({
        pathname: '/(client)/orders/[id]',
        params: { id: order._id },
      });
    },
    onError: (err) => {
      toast.error('No pudimos crear el pedido', {
        description: extractErrorMessage(err),
      });
    },
  });

  const handleConfirmOrder = () => {
    if (!hasValidPhone) {
      toast.warning('Número de celular obligatorio', {
        description:
          'Registra tu número de celular para que el repartidor pueda contactarte antes de confirmar el pedido.',
      });
      return;
    }

    if (!customAddress.trim() || customAddress.trim().length < 6) {
      toast.warning('Dirección de entrega requerida', {
        description:
          'Selecciona una dirección de tu libreta o escribe la dirección exacta de entrega.',
      });
      return;
    }

    if (cashInputError) {
      toast.warning('Revisa el monto en efectivo', {
        description: cashInputError,
      });
      return;
    }

    orderMutation.mutate();
  };

  const handleGoBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(client)/cart');
    }
  };

  if (!isAuthenticated) {
    return (
      <SafeAreaView
        edges={['top', 'bottom']}
        style={[styles.centerWrap, { backgroundColor: colors.bg }]}
      >
        <EmptyState
          icon={ShoppingBag}
          title="Inicia sesión para finalizar tu pedido"
          description="Ingresa a tu cuenta para confirmar dirección y método de pago."
          actionLabel="Iniciar Sesión"
          onAction={() => router.replace('/(auth)/login')}
        />
      </SafeAreaView>
    );
  }

  if (orderSubmitted || processingMp) {
    return (
      <SafeAreaView
        edges={['top', 'bottom']}
        style={[styles.loadingWrap, { backgroundColor: colors.bg }]}
      >
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={[styles.loadingTitle, { color: colors.text }]}>
          {paymentMethod === 'MERCADOPAGO'
            ? 'Conectando con MercadoPago Checkout Pro...'
            : 'Confirmando tu pedido...'}
        </Text>
        <Text style={[styles.loadingSub, { color: colors.textSecondary }]}>
          Por favor espera un momento mientras procesamos tu orden.
        </Text>
      </SafeAreaView>
    );
  }

  if (loadingCart) {
    return (
      <SafeAreaView
        edges={['top', 'bottom']}
        style={[styles.centerWrap, { backgroundColor: colors.bg }]}
      >
        <Skeleton height={44} style={{ marginBottom: 14 }} />
        <Skeleton height={150} style={{ marginBottom: 14 }} />
        <Skeleton height={140} style={{ marginBottom: 14 }} />
        <Skeleton height={220} />
      </SafeAreaView>
    );
  }

  if (items.length === 0) {
    return (
      <SafeAreaView
        edges={['top', 'bottom']}
        style={[styles.centerWrap, { backgroundColor: colors.bg }]}
      >
        <EmptyState
          icon={ShoppingBag}
          title="Tu carrito está vacío"
          description="Agrega productos desde el catálogo antes de proceder al Checkout."
          actionLabel="Explorar Catálogo"
          onAction={() => router.replace('/(client)')}
        />
      </SafeAreaView>
    );
  }

  const totalUnits = items.reduce((s, i) => s + i.quantity, 0);

  return (
    <SafeAreaView
      edges={['top', 'bottom']}
      style={[styles.root, { backgroundColor: colors.bg }]}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.root}
      >
        <ScrollView
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.scrollContent}
        >
          {/* Cabecera estilo Web */}
          <View style={styles.topHeader}>
            <View style={styles.topBar}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Volver al carrito"
                onPress={handleGoBack}
                style={[
                  styles.backBtn,
                  {
                    backgroundColor: colors.surface,
                    borderColor: colors.border,
                  },
                ]}
              >
                <ArrowLeft size={18} color={colors.text} strokeWidth={2.2} />
              </Pressable>
              <View style={{ flex: 1 }}>
                <Text style={[styles.screenTitle, { color: colors.text }]}>
                  Confirmación y Checkout Seguro
                </Text>
                <Text
                  style={[styles.screenSub, { color: colors.textSecondary }]}
                >
                  Verifica tu dirección, productos y elige cómo prefieres pagar.
                </Text>
              </View>
            </View>

            <View
              style={[
                styles.trustPill,
                {
                  backgroundColor: colors.successSoft,
                  borderColor: colors.successBorder,
                },
              ]}
            >
              <ShieldCheck size={15} color={colors.success} strokeWidth={2.2} />
              <Text style={[styles.trustText, { color: colors.success }]}>
                Pago Online (MercadoPago) o Efectivo Contraentrega
              </Text>
            </View>
          </View>

          {/* PASO 1: Dirección de Entrega */}
          <View
            style={[
              styles.card,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <View style={styles.cardHeader}>
              <View style={styles.stepTitleWrap}>
                <View
                  style={[
                    styles.stepBadge,
                    { backgroundColor: colors.primary },
                  ]}
                >
                  <Text style={styles.stepBadgeText}>1</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.cardTitle, { color: colors.text }]}>
                    Dirección de Entrega
                  </Text>
                  <Text
                    style={[styles.cardSub, { color: colors.textSecondary }]}
                  >
                    Elige una dirección guardada o usa el mapa GPS
                  </Text>
                </View>
              </View>

              <Pressable
                accessibilityRole="button"
                onPress={() => router.push('/addresses')}
                style={[
                  styles.manageBtn,
                  {
                    backgroundColor: colors.primarySoft,
                    borderColor: colors.primaryBorder,
                  },
                ]}
              >
                <Plus size={13} color={colors.primary} strokeWidth={2.5} />
                <Text style={[styles.manageText, { color: colors.primary }]}>
                  GPS
                </Text>
              </Pressable>
            </View>

            {loadingAddresses ? (
              <Text style={[styles.loadingHint, { color: colors.textMuted }]}>
                Cargando tu libreta de direcciones...
              </Text>
            ) : addresses.length > 0 ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.addrChips}
              >
                {addresses.map((addr) => {
                  const active = selectedAddressId === addr._id;
                  return (
                    <Pressable
                      key={addr._id}
                      onPress={() => handleSelectAddress(addr)}
                      style={[
                        styles.addrChip,
                        {
                          backgroundColor: active
                            ? colors.primarySoft
                            : colors.surfaceMuted,
                          borderColor: active
                            ? colors.primary
                            : colors.borderStrong,
                        },
                      ]}
                    >
                      <View style={styles.addrChipTop}>
                        <View style={styles.addrChipTitleRow}>
                          <MapPin
                            size={14}
                            color={active ? colors.primary : colors.textMuted}
                            strokeWidth={2.2}
                          />
                          <Text
                            numberOfLines={1}
                            style={[
                              styles.addrChipTitle,
                              {
                                color: active
                                  ? colors.primaryText
                                  : colors.text,
                              },
                            ]}
                          >
                            {addr.title}
                          </Text>
                        </View>
                        {active ? (
                          <CheckCircle2
                            size={15}
                            color={colors.primary}
                            strokeWidth={2.4}
                          />
                        ) : null}
                      </View>
                      <Text
                        numberOfLines={2}
                        style={[
                          styles.addrChipSub,
                          { color: colors.textSecondary },
                        ]}
                      >
                        {addr.street}, {addr.city}
                      </Text>
                      {addr.deliveryInstructions ? (
                        <Text
                          numberOfLines={1}
                          style={[
                            styles.addrChipRef,
                            { color: colors.textMuted },
                          ]}
                        >
                          Ref: {addr.deliveryInstructions}
                        </Text>
                      ) : null}
                    </Pressable>
                  );
                })}
              </ScrollView>
            ) : (
              <View
                style={[
                  styles.emptyAddrBox,
                  {
                    borderColor: colors.borderStrong,
                    backgroundColor: colors.surfaceMuted,
                  },
                ]}
              >
                <Text
                  style={[styles.emptyAddrText, { color: colors.textSecondary }]}
                >
                  Aún no tienes direcciones guardadas en tu libreta.
                </Text>
                <Button
                  title="Abrir GPS y Crear Dirección"
                  variant="secondary"
                  size="sm"
                  leftIcon={<MapPin size={14} color="#FFFFFF" />}
                  onPress={() => router.push('/addresses')}
                />
              </View>
            )}

            <Input
              label="Dirección exacta que recibirá el repartidor (Editable)"
              value={customAddress}
              onChangeText={setCustomAddress}
              placeholder="Ej. Casa: Calle 85 #15-20 Apto 402, Bogotá (Portería vidrio)"
              leftIcon={<Truck size={16} color={colors.textMuted} />}
            />
          </View>

          {/* PASO 2: Productos de tu Pedido (igual a Web) */}
          <View
            style={[
              styles.card,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <View style={styles.stepTitleWrap}>
              <View
                style={[styles.stepBadge, { backgroundColor: colors.primary }]}
              >
                <Text style={styles.stepBadgeText}>2</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.cardTitle, { color: colors.text }]}>
                  Productos de tu Pedido ({totalUnits})
                </Text>
                <Text style={[styles.cardSub, { color: colors.textSecondary }]}>
                  Revisa las cantidades antes de confirmar tu pedido
                </Text>
              </View>
            </View>

            <View style={styles.reviewItemsList}>
              {items.map((item, idx) => {
                const prod =
                  typeof item.productId === 'object' && item.productId !== null
                    ? (item.productId as Product)
                    : null;
                const prodId = prod ? prod._id : String(item.productId);
                const prodName = prod?.name ?? `Producto #${idx + 1}`;
                const prodImage = prod?.image?.trim();

                return (
                  <View
                    key={prodId}
                    style={[
                      styles.reviewItemRow,
                      idx > 0 && {
                        borderTopWidth: 1,
                        borderTopColor: colors.border,
                        paddingTop: 11,
                      },
                    ]}
                  >
                    <View style={styles.reviewItemLeft}>
                      {prodImage ? (
                        <Image
                          source={{ uri: prodImage }}
                          style={styles.reviewItemImg}
                        />
                      ) : (
                        <View
                          style={[
                            styles.reviewItemPlaceholder,
                            { backgroundColor: colors.primarySoft },
                          ]}
                        >
                          <ShoppingBag
                            size={18}
                            color={colors.primary}
                            strokeWidth={2}
                          />
                        </View>
                      )}
                      <View style={{ flex: 1 }}>
                        <Text
                          numberOfLines={1}
                          style={[styles.reviewItemName, { color: colors.text }]}
                        >
                          {prodName}
                        </Text>
                        <Text
                          style={[
                            styles.reviewItemMeta,
                            { color: colors.textSecondary },
                          ]}
                        >
                          Cantidad:{' '}
                          <Text style={{ fontFamily: FONTS.sansBold }}>
                            {item.quantity}
                          </Text>{' '}
                          × {formatCurrency(item.price)}
                        </Text>
                      </View>
                    </View>

                    <Text
                      style={[styles.reviewItemTotal, { color: colors.text }]}
                    >
                      {formatCurrency(item.price * item.quantity)}
                    </Text>
                  </View>
                );
              })}
            </View>
          </View>

          {/* PASO 3: Resumen y Método de Pago */}
          <View
            style={[
              styles.card,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <View style={styles.stepTitleWrap}>
              <View
                style={[styles.stepBadge, { backgroundColor: colors.primary }]}
              >
                <Text style={styles.stepBadgeText}>3</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.cardTitle, { color: colors.text }]}>
                  Resumen y Método de Pago
                </Text>
                <Text style={[styles.cardSub, { color: colors.textSecondary }]}>
                  Elige cómo prefieres pagar y aplica tu cupón promocional
                </Text>
              </View>
            </View>

            <Text
              style={[styles.methodGroupLabel, { color: colors.textMuted }]}
            >
              ¿CÓMO DESEAS PAGAR?
            </Text>

            <View accessibilityRole="radiogroup" style={{ gap: 10 }}>
              {/* Opción MercadoPago (naranja igual que Web) */}
              <Pressable
                accessibilityRole="radio"
                accessibilityState={{
                  checked: paymentMethod === 'MERCADOPAGO',
                  disabled: !isMercadoPagoEnabled,
                }}
                disabled={!isMercadoPagoEnabled}
                onPress={() => {
                  if (isMercadoPagoEnabled) setPaymentMethod('MERCADOPAGO');
                }}
                style={[
                  styles.methodOption,
                  {
                    opacity: isMercadoPagoEnabled ? 1 : 0.58,
                    backgroundColor:
                      isMercadoPagoEnabled && paymentMethod === 'MERCADOPAGO'
                        ? colors.primarySoft
                        : colors.surfaceMuted,
                    borderColor:
                      isMercadoPagoEnabled && paymentMethod === 'MERCADOPAGO'
                        ? colors.primary
                        : colors.borderStrong,
                  },
                ]}
              >
                <View
                  style={[
                    styles.methodIconBox,
                    {
                      backgroundColor:
                        isMercadoPagoEnabled && paymentMethod === 'MERCADOPAGO'
                          ? colors.primary
                          : colors.surface,
                    },
                  ]}
                >
                  {isMercadoPagoEnabled ? (
                    <CreditCard
                      size={20}
                      color={
                        paymentMethod === 'MERCADOPAGO'
                          ? '#FFFFFF'
                          : colors.textSecondary
                      }
                      strokeWidth={2.1}
                    />
                  ) : (
                    <Lock
                      size={18}
                      color={colors.textMuted}
                      strokeWidth={2.1}
                    />
                  )}
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.methodTitle, { color: colors.text }]}>
                    {isMercadoPagoEnabled
                      ? 'Pago en Línea (MercadoPago)'
                      : 'MercadoPago · No disponible'}
                  </Text>
                  <Text
                    style={[styles.methodSub, { color: colors.textSecondary }]}
                  >
                    {isMercadoPagoEnabled
                      ? 'Tarjeta crédito/débito, PSE o Nequi · Pago anticipado seguro'
                      : 'Temporalmente deshabilitado. Puedes pagar en efectivo contraentrega.'}
                  </Text>
                </View>
                {isMercadoPagoEnabled && paymentMethod === 'MERCADOPAGO' ? (
                  <CheckCircle2
                    size={20}
                    color={colors.primary}
                    strokeWidth={2.4}
                  />
                ) : null}
              </Pressable>

              {/* Opción Efectivo Contraentrega (verde igual que Web) */}
              <Pressable
                accessibilityRole="radio"
                accessibilityState={{
                  checked: paymentMethod === 'CASH_ON_DELIVERY',
                }}
                onPress={() => setPaymentMethod('CASH_ON_DELIVERY')}
                style={[
                  styles.methodOption,
                  {
                    backgroundColor:
                      paymentMethod === 'CASH_ON_DELIVERY'
                        ? colors.successSoft
                        : colors.surfaceMuted,
                    borderColor:
                      paymentMethod === 'CASH_ON_DELIVERY'
                        ? colors.success
                        : colors.borderStrong,
                  },
                ]}
              >
                <View
                  style={[
                    styles.methodIconBox,
                    {
                      backgroundColor:
                        paymentMethod === 'CASH_ON_DELIVERY'
                          ? colors.success
                          : colors.surface,
                    },
                  ]}
                >
                  <Banknote
                    size={20}
                    color={
                      paymentMethod === 'CASH_ON_DELIVERY'
                        ? '#FFFFFF'
                        : colors.textSecondary
                    }
                    strokeWidth={2.1}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.methodTitle, { color: colors.text }]}>
                    Efectivo Contraentrega
                  </Text>
                  <Text
                    style={[styles.methodSub, { color: colors.textSecondary }]}
                  >
                    Pagas en efectivo al repartidor al recibir tu pedido en la
                    puerta
                  </Text>
                </View>
                {paymentMethod === 'CASH_ON_DELIVERY' ? (
                  <CheckCircle2
                    size={20}
                    color={colors.success}
                    strokeWidth={2.4}
                  />
                ) : null}
              </Pressable>
            </View>

            {/* Calculadora de Cambio en Efectivo (opcional, idéntica a Web) */}
            {paymentMethod === 'CASH_ON_DELIVERY' ? (
              <View
                style={[
                  styles.cashBox,
                  {
                    backgroundColor: colors.successSoft,
                    borderColor: colors.successBorder,
                  },
                ]}
              >
                <Input
                  label="¿Con cuánto vas a pagar? (Opcional, para llevar cambio)"
                  value={cashAmountInput}
                  onChangeText={(txt) =>
                    setCashAmountInput(txt.replace(/\D/g, ''))
                  }
                  keyboardType="numeric"
                  placeholder={`Ej. ${Math.ceil(finalTotal / 10000) * 10000 || 50000}`}
                  leftIcon={<Banknote size={16} color={colors.success} />}
                  error={cashInputError}
                />

                {quickDenominations.length > 0 ? (
                  <View style={styles.denomRow}>
                    {quickDenominations.map((amt) => {
                      const active = parsedCashAmount === amt;
                      return (
                        <Pressable
                          key={amt}
                          onPress={() => setCashAmountInput(String(amt))}
                          style={[
                            styles.denomChip,
                            {
                              backgroundColor: active
                                ? colors.success
                                : colors.surface,
                              borderColor: active
                                ? colors.success
                                : colors.borderStrong,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.denomText,
                              { color: active ? '#FFFFFF' : colors.text },
                            ]}
                          >
                            {amt === finalTotal
                              ? 'Pago exacto'
                              : formatCurrency(amt)}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                ) : null}

                {parsedCashAmount !== undefined && !cashInputError ? (
                  <View
                    style={[
                      styles.changeRow,
                      { borderTopColor: colors.successBorder },
                    ]}
                  >
                    <Text
                      style={[styles.changeLabel, { color: colors.success }]}
                    >
                      {estimatedChange === 0
                        ? 'Pago exacto · Sin devueltas'
                        : 'Vueltas que llevará el repartidor:'}
                    </Text>
                    {estimatedChange > 0 ? (
                      <Text
                        style={[styles.changeVal, { color: colors.success }]}
                      >
                        {formatCurrency(estimatedChange)}
                      </Text>
                    ) : null}
                  </View>
                ) : null}
              </View>
            ) : null}

            {/* Cupón de descuento */}
            <CouponBox orderTotal={subtotal} />

            {/* Desglose Financiero */}
            <View
              style={[
                styles.breakdownBox,
                {
                  borderTopColor: colors.border,
                  borderBottomColor: colors.border,
                },
              ]}
            >
              <View style={styles.row}>
                <Text
                  style={[styles.rowLabel, { color: colors.textSecondary }]}
                >
                  Subtotal productos
                </Text>
                <Text style={[styles.rowVal, { color: colors.text }]}>
                  {formatCurrency(subtotal)}
                </Text>
              </View>

              <View style={styles.row}>
                <View style={styles.inlineIcon}>
                  <Truck size={14} color={colors.primary} strokeWidth={2.1} />
                  <Text
                    style={[styles.rowLabel, { color: colors.textSecondary }]}
                  >
                    Costo de domicilio
                  </Text>
                </View>
                {appliedDeliveryFee > 0 ? (
                  <Text style={[styles.rowVal, { color: colors.text }]}>
                    {formatCurrency(appliedDeliveryFee)}
                  </Text>
                ) : (
                  <View
                    style={[
                      styles.freeBadge,
                      { backgroundColor: colors.successSoft },
                    ]}
                  >
                    <Text style={[styles.freeText, { color: colors.success }]}>
                      GRATIS
                    </Text>
                  </View>
                )}
              </View>

              {riderDiscount > 0 && riderQuota ? (
                <View style={styles.row}>
                  <View style={styles.inlineIcon}>
                    <Bike
                      size={14}
                      color={colors.secondary}
                      strokeWidth={2.2}
                    />
                    <Text
                      style={[styles.rowLabel, { color: colors.secondary }]}
                    >
                      Beneficio Mensajero (-{riderQuota.discountPercent || 10}%
                      · {riderQuota.remaining}/{riderQuota.monthlyLimit} disp.)
                    </Text>
                  </View>
                  <Text style={[styles.rowVal, { color: colors.secondary }]}>
                    -{formatCurrency(riderDiscount)}
                  </Text>
                </View>
              ) : null}

              {isRider && riderQuota && !riderQuota.eligible ? (
                <View style={styles.row}>
                  <Text style={[styles.quotaExhausted, { color: colors.textMuted }]}>
                    Cupo mensual -10% repartidor agotado (
                    {riderQuota.usedThisMonth}/{riderQuota.monthlyLimit})
                  </Text>
                  <Text style={[styles.quotaExhausted, { color: colors.textMuted }]}>
                    $0
                  </Text>
                </View>
              ) : null}

              {couponDiscount > 0 ? (
                <View style={styles.row}>
                  <Text style={[styles.rowLabel, { color: colors.success }]}>
                    Cupón ({appliedCoupon?.code})
                  </Text>
                  <Text style={[styles.rowVal, { color: colors.success }]}>
                    -{formatCurrency(couponDiscount)}
                  </Text>
                </View>
              ) : null}

              <View
                style={[styles.totalRow, { borderTopColor: colors.border }]}
              >
                <Text style={[styles.totalLabel, { color: colors.text }]}>
                  Total a Pagar
                </Text>
                <Text style={[styles.totalVal, { color: colors.primary }]}>
                  {formatCurrency(finalTotal)}
                </Text>
              </View>
            </View>

            {/* Alerta bloqueante de celular obligatorio igual que en Web */}
            {!hasValidPhone ? (
              <View
                style={[
                  styles.phoneBanner,
                  {
                    backgroundColor: colors.warningSoft,
                    borderColor: colors.warningBorder,
                  },
                ]}
              >
                <View style={styles.phoneHeader}>
                  <Phone size={16} color={colors.warning} strokeWidth={2.2} />
                  <Text style={[styles.phoneTitle, { color: colors.text }]}>
                    Número de celular obligatorio para pedir
                  </Text>
                </View>
                <Text
                  style={[styles.phoneDesc, { color: colors.textSecondary }]}
                >
                  Ingresa tu celular para que el repartidor coordine la entrega
                  y desbloquear la confirmación.
                </Text>
                <Input
                  value={inlinePhone}
                  onChangeText={(val) => {
                    setInlinePhone(val);
                    if (inlinePhoneError) setInlinePhoneError(undefined);
                  }}
                  keyboardType="phone-pad"
                  placeholder="Ej. 300 123 4567"
                  leftIcon={<Phone size={15} color={colors.textMuted} />}
                  error={inlinePhoneError}
                />
                <Button
                  title="Guardar celular y continuar"
                  variant="secondary"
                  size="md"
                  fullWidth
                  loading={savingPhone}
                  onPress={() => void handleSaveInlinePhone()}
                />
              </View>
            ) : null}

            {/* Botón Principal */}
            <Button
              title={
                paymentMethod === 'MERCADOPAGO'
                  ? `Confirmar y Pagar con MercadoPago`
                  : `Confirmar Pedido Contraentrega`
              }
              size="lg"
              fullWidth
              loading={orderMutation.isPending || processingMp}
              disabled={
                orderMutation.isPending ||
                processingMp ||
                !hasValidPhone ||
                Boolean(cashInputError)
              }
              leftIcon={
                paymentMethod === 'MERCADOPAGO' ? (
                  <CreditCard size={19} color="#FFFFFF" strokeWidth={2.2} />
                ) : (
                  <Banknote size={19} color="#FFFFFF" strokeWidth={2.2} />
                )
              }
              onPress={handleConfirmOrder}
            />

            {/* Aviso de seguridad igual que en Web */}
            <View
              style={[
                styles.securityBox,
                { backgroundColor: colors.surfaceMuted },
              ]}
            >
              <Lock size={15} color={colors.primary} strokeWidth={2.2} />
              <Text
                style={[styles.securityText, { color: colors.textSecondary }]}
              >
                {paymentMethod === 'MERCADOPAGO'
                  ? 'Al confirmar, registraremos tu pedido y te llevaremos a MercadoPago Checkout Pro para pagar con tarjeta, PSE o Nequi de forma protegida.'
                  : `Tu pedido se enviará directo a confirmación del local. Ten listo el efectivo por ${formatCurrency(finalTotal)} al momento de la entrega.`}
              </Text>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  centerWrap: {
    flex: 1,
    padding: 16,
    justifyContent: 'center',
  },
  loadingWrap: {
    flex: 1,
    padding: 24,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  loadingTitle: {
    fontFamily: FONTS.headingSemi,
    fontSize: 17,
    textAlign: 'center',
  },
  loadingSub: {
    fontFamily: FONTS.sans,
    fontSize: 13.5,
    textAlign: 'center',
  },
  scrollContent: {
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 34,
    gap: 14,
  },
  topHeader: {
    gap: 10,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  screenTitle: {
    fontFamily: FONTS.heading,
    fontSize: 20,
    lineHeight: 25,
  },
  screenSub: {
    fontFamily: FONTS.sans,
    fontSize: 12.5,
    marginTop: 2,
    lineHeight: 17,
  },
  trustPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  trustText: {
    fontFamily: FONTS.sansBold,
    fontSize: 12,
    flex: 1,
  },
  card: {
    borderRadius: 22,
    borderWidth: 1,
    padding: 16,
    gap: 13,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  stepTitleWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  stepBadge: {
    width: 30,
    height: 30,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepBadgeText: {
    color: '#FFFFFF',
    fontFamily: FONTS.heading,
    fontSize: 14,
  },
  cardTitle: {
    fontFamily: FONTS.headingSemi,
    fontSize: 16,
  },
  cardSub: {
    fontFamily: FONTS.sans,
    fontSize: 12,
    marginTop: 1,
  },
  manageBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  manageText: {
    fontFamily: FONTS.sansBold,
    fontSize: 12,
  },
  loadingHint: {
    fontFamily: FONTS.sans,
    fontSize: 12.5,
    paddingVertical: 6,
  },
  addrChips: {
    gap: 8,
  },
  addrChip: {
    width: 195,
    borderRadius: 15,
    borderWidth: 1.5,
    padding: 11,
    gap: 4,
  },
  addrChipTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  addrChipTitleRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  addrChipTitle: {
    fontFamily: FONTS.sansBold,
    fontSize: 13.5,
    flex: 1,
  },
  addrChipSub: {
    fontFamily: FONTS.sans,
    fontSize: 12,
    lineHeight: 16,
  },
  addrChipRef: {
    fontFamily: FONTS.sans,
    fontSize: 11,
    fontStyle: 'italic',
  },
  emptyAddrBox: {
    borderRadius: 16,
    borderWidth: 1,
    borderStyle: 'dashed',
    padding: 14,
    alignItems: 'center',
    gap: 10,
  },
  emptyAddrText: {
    fontFamily: FONTS.sans,
    fontSize: 12.5,
    textAlign: 'center',
  },
  reviewItemsList: {
    gap: 11,
  },
  reviewItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  reviewItemLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  reviewItemImg: {
    width: 52,
    height: 52,
    borderRadius: 13,
  },
  reviewItemPlaceholder: {
    width: 52,
    height: 52,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reviewItemName: {
    fontFamily: FONTS.sansBold,
    fontSize: 14,
  },
  reviewItemMeta: {
    fontFamily: FONTS.sans,
    fontSize: 12,
    marginTop: 2,
  },
  reviewItemTotal: {
    fontFamily: FONTS.heading,
    fontSize: 14.5,
  },
  methodGroupLabel: {
    fontFamily: FONTS.sansBold,
    fontSize: 11,
    letterSpacing: 0.7,
  },
  methodOption: {
    borderRadius: 16,
    borderWidth: 1.5,
    padding: 13,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },
  methodIconBox: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  methodTitle: {
    fontFamily: FONTS.headingSemi,
    fontSize: 14.5,
  },
  methodSub: {
    fontFamily: FONTS.sans,
    fontSize: 12,
    marginTop: 2,
    lineHeight: 16,
  },
  cashBox: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 13,
    gap: 10,
  },
  denomRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  denomChip: {
    borderRadius: 11,
    borderWidth: 1,
    paddingHorizontal: 11,
    paddingVertical: 7,
  },
  denomText: {
    fontFamily: FONTS.sansBold,
    fontSize: 12,
  },
  changeRow: {
    borderTopWidth: 1,
    paddingTop: 9,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  changeLabel: {
    fontFamily: FONTS.sansBold,
    fontSize: 12.5,
    flex: 1,
  },
  changeVal: {
    fontFamily: FONTS.heading,
    fontSize: 15,
  },
  breakdownBox: {
    borderTopWidth: 1,
    borderBottomWidth: 1,
    paddingVertical: 13,
    gap: 9,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  inlineIcon: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    flex: 1,
  },
  rowLabel: {
    fontFamily: FONTS.sansMedium,
    fontSize: 13.5,
  },
  rowVal: {
    fontFamily: FONTS.sansSemi,
    fontSize: 13.5,
  },
  freeBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  freeText: {
    fontFamily: FONTS.sansBold,
    fontSize: 11,
  },
  quotaExhausted: {
    fontFamily: FONTS.sans,
    fontSize: 12,
  },
  totalRow: {
    marginTop: 4,
    paddingTop: 11,
    borderTopWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  totalLabel: {
    fontFamily: FONTS.heading,
    fontSize: 16.5,
  },
  totalVal: {
    fontFamily: FONTS.heading,
    fontSize: 22,
  },
  phoneBanner: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 14,
    gap: 10,
  },
  phoneHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  phoneTitle: {
    fontFamily: FONTS.headingSemi,
    fontSize: 14,
    flex: 1,
  },
  phoneDesc: {
    fontFamily: FONTS.sans,
    fontSize: 12,
    lineHeight: 17,
  },
  securityBox: {
    borderRadius: 14,
    padding: 12,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  securityText: {
    flex: 1,
    fontFamily: FONTS.sans,
    fontSize: 11.5,
    lineHeight: 16,
  },
});
