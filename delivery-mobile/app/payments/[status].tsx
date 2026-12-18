import { useQueryClient } from '@tanstack/react-query';
import * as Linking from 'expo-linking';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  CreditCard,
  Package,
  RefreshCw,
  Sparkles,
  XCircle,
} from 'lucide-react-native';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { extractErrorMessage } from '@/api/axios.client';
import {
  payOrderApi,
  verifyOrderPaymentApi,
} from '@/api/endpoints/orders.api';
import { Button } from '@/components/ui/Button';
import { toast } from '@/store/useToastStore';
import { FONTS, useAppTheme } from '@/theme/colors';

type ResultStatus = 'success' | 'pending' | 'failure';

function firstParam(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? '';
  return value ?? '';
}

export default function PaymentResultScreen() {
  const router = useRouter();
  const colors = useAppTheme();
  const queryClient = useQueryClient();
  const params = useLocalSearchParams<{
    status?: string;
    external_reference?: string;
    orderId?: string;
    payment_id?: string;
    collection_id?: string;
  }>();

  const [retrying, setRetrying] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [verifiedStatus, setVerifiedStatus] = useState<ResultStatus | null>(
    null,
  );

  const rawStatus = firstParam(params.status) || 'success';
  const orderId =
    firstParam(params.external_reference) || firstParam(params.orderId);
  const paymentId =
    firstParam(params.payment_id) || firstParam(params.collection_id);

  const initialStatus: ResultStatus =
    rawStatus === 'failure' || rawStatus === 'rejected'
      ? 'failure'
      : rawStatus === 'pending' || rawStatus === 'in_process'
        ? 'pending'
        : 'success';

  useEffect(() => {
    let active = true;

    async function syncPayment() {
      if (!orderId || !paymentId || paymentId === 'null') return;
      setVerifying(true);
      try {
        const res = await verifyOrderPaymentApi(orderId, paymentId);
        if (!active) return;

        void queryClient.invalidateQueries({ queryKey: ['order', orderId] });
        void queryClient.invalidateQueries({ queryKey: ['my-orders'] });

        if (res.paymentStatus === 'PAID' || res.status === 'PAID') {
          setVerifiedStatus('success');
        } else if (res.paymentStatus === 'FAILED' || res.status === 'FAILED') {
          setVerifiedStatus('failure');
        } else {
          setVerifiedStatus('pending');
        }
      } catch {
        // Si ya fue sincronizado por webhook o redirección, respetamos el estado de la URL
      } finally {
        if (active) setVerifying(false);
      }
    }

    void syncPayment();
    return () => {
      active = false;
    };
  }, [orderId, paymentId, queryClient]);

  const normalizedStatus = verifiedStatus ?? initialStatus;

  const handleRetryPayment = async () => {
    if (!orderId) {
      router.replace('/(client)/orders');
      return;
    }

    setRetrying(true);
    try {
      const mobileReturnUrl =
        Platform.OS === 'web' ? undefined : Linking.createURL('payments');
      const { paymentUrl } = await payOrderApi(
        orderId,
        Platform.OS === 'web'
          ? { platform: 'web' }
          : { platform: 'mobile', returnUrl: mobileReturnUrl },
      );
      if (paymentUrl) {
        if (Platform.OS === 'web') {
          const g = globalThis as unknown as {
            window?: { location?: { href: string } };
          };
          if (g.window?.location) {
            g.window.location.href = paymentUrl;
            return;
          }
        }
        await WebBrowser.openAuthSessionAsync(
          paymentUrl,
          mobileReturnUrl ?? 'deliverypro://payments',
        );
      }
    } catch (err) {
      toast.error('No se pudo reiniciar MercadoPago', {
        description: extractErrorMessage(err),
      });
      router.replace({
        pathname: '/(client)/orders/[id]',
        params: { id: orderId },
      });
    } finally {
      setRetrying(false);
    }
  };

  const iconBg =
    normalizedStatus === 'success'
      ? colors.successSoft
      : normalizedStatus === 'pending'
        ? colors.warningSoft
        : colors.dangerSoft;

  const accentColor =
    normalizedStatus === 'success'
      ? colors.success
      : normalizedStatus === 'pending'
        ? colors.warning
        : colors.danger;

  return (
    <SafeAreaView
      edges={['top', 'bottom']}
      style={[styles.safe, { backgroundColor: colors.bg }]}
    >
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <View
          style={[
            styles.card,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          {verifying ? (
            <View
              style={[
                styles.verifyingPill,
                { backgroundColor: colors.secondarySoft },
              ]}
            >
              <ActivityIndicator size="small" color={colors.secondary} />
              <Text
                style={[styles.verifyingText, { color: colors.secondary }]}
              >
                Confirmando transacción con MercadoPago...
              </Text>
            </View>
          ) : null}

          <View style={[styles.iconBox, { backgroundColor: iconBg }]}>
            {normalizedStatus === 'success' ? (
              <CheckCircle2 size={38} color={accentColor} strokeWidth={2.2} />
            ) : normalizedStatus === 'pending' ? (
              <Clock size={38} color={accentColor} strokeWidth={2.2} />
            ) : (
              <XCircle size={38} color={accentColor} strokeWidth={2.2} />
            )}
          </View>

          <View style={[styles.badgePill, { backgroundColor: iconBg }]}>
            {normalizedStatus === 'success' ? (
              <Sparkles size={13} color={accentColor} strokeWidth={2.2} />
            ) : normalizedStatus === 'pending' ? (
              <Clock size={13} color={accentColor} strokeWidth={2.2} />
            ) : (
              <CreditCard size={13} color={accentColor} strokeWidth={2.2} />
            )}
            <Text style={[styles.badgeText, { color: accentColor }]}>
              {normalizedStatus === 'success'
                ? 'MercadoPago · Pago Aprobado'
                : normalizedStatus === 'pending'
                  ? 'MercadoPago · En Validación'
                  : 'MercadoPago · Pago No Completado'}
            </Text>
          </View>

          <Text style={[styles.title, { color: colors.text }]}>
            {normalizedStatus === 'success'
              ? '¡Tu pago fue procesado con éxito!'
              : normalizedStatus === 'pending'
                ? 'Tu pago está siendo procesado'
                : 'No pudimos procesar el pago'}
          </Text>

          <Text style={[styles.desc, { color: colors.textSecondary }]}>
            {normalizedStatus === 'success'
              ? 'Hemos recibido la confirmación de tu pago. Ya estamos alistando tu pedido para enviarlo a tu dirección.'
              : normalizedStatus === 'pending'
                ? 'Tan pronto la entidad financiera confirme la transacción, actualizaremos el estado de tu orden automáticamente.'
                : 'Tu pedido sigue guardado en tu cuenta para que puedas reintentar el pago sin volver a armar el carrito.'}
          </Text>

          {orderId || paymentId ? (
            <View
              style={[
                styles.metaBox,
                {
                  backgroundColor: colors.surfaceMuted,
                  borderColor: colors.border,
                },
              ]}
            >
              {orderId ? (
                <View style={styles.metaRow}>
                  <Text
                    style={[styles.metaLabel, { color: colors.textSecondary }]}
                  >
                    ID de Orden:
                  </Text>
                  <Text style={[styles.metaVal, { color: colors.text }]}>
                    #{orderId.slice(-8).toUpperCase()}
                  </Text>
                </View>
              ) : null}
              {paymentId ? (
                <View style={styles.metaRow}>
                  <Text
                    style={[styles.metaLabel, { color: colors.textSecondary }]}
                  >
                    Referencia MercadoPago:
                  </Text>
                  <Text style={[styles.metaVal, { color: colors.text }]}>
                    {paymentId}
                  </Text>
                </View>
              ) : null}
            </View>
          ) : null}

          <View style={styles.actions}>
            {normalizedStatus === 'failure' && orderId ? (
              <Button
                title="Reintentar Pago"
                variant="primary"
                size="lg"
                fullWidth
                loading={retrying}
                leftIcon={<RefreshCw size={17} color="#FFFFFF" />}
                onPress={() => void handleRetryPayment()}
              />
            ) : null}

            {orderId ? (
              <Button
                title="Ver Seguimiento del Pedido"
                variant={normalizedStatus === 'failure' ? 'outline' : 'primary'}
                size="lg"
                fullWidth
                rightIcon={
                  <ArrowRight
                    size={17}
                    color={
                      normalizedStatus === 'failure' ? colors.text : '#FFFFFF'
                    }
                  />
                }
                onPress={() =>
                  router.replace({
                    pathname: '/(client)/orders/[id]',
                    params: { id: orderId },
                  })
                }
              />
            ) : (
              <Button
                title="Ir a Mis Pedidos"
                variant="primary"
                size="lg"
                fullWidth
                leftIcon={<Package size={17} color="#FFFFFF" />}
                onPress={() => router.replace('/(client)/orders')}
              />
            )}

            <Button
              title="Volver al Catálogo"
              variant="ghost"
              size="md"
              fullWidth
              onPress={() => router.replace('/(client)')}
            />
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scrollContent: {
    flexGrow: 1,
    padding: 18,
    justifyContent: 'center',
  },
  card: {
    borderRadius: 26,
    borderWidth: 1,
    padding: 24,
    alignItems: 'center',
    gap: 14,
  },
  verifyingPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
  },
  verifyingText: {
    fontFamily: FONTS.sansBold,
    fontSize: 12,
  },
  iconBox: {
    width: 78,
    height: 78,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
  },
  badgeText: {
    fontFamily: FONTS.sansBold,
    fontSize: 12,
  },
  title: {
    fontFamily: FONTS.heading,
    fontSize: 22,
    textAlign: 'center',
  },
  desc: {
    fontFamily: FONTS.sans,
    fontSize: 13.5,
    lineHeight: 20,
    textAlign: 'center',
  },
  metaBox: {
    width: '100%',
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
    gap: 8,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  metaLabel: {
    fontFamily: FONTS.sans,
    fontSize: 12.5,
  },
  metaVal: {
    fontFamily: FONTS.sansBold,
    fontSize: 12.5,
  },
  actions: {
    width: '100%',
    gap: 10,
    marginTop: 6,
  },
});
