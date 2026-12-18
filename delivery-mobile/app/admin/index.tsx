import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Banknote,
  Bike,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Clock,
  MapPin,
  Phone,
  Truck,
  User as UserIcon,
  XCircle,
} from 'lucide-react-native';
import React, { useMemo, useState } from 'react';
import {
  Alert,
  Linking,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { extractErrorMessage } from '@/api/axios.client';
import {
  getAllOrdersAdminApi,
  getAllowedOrderTransitions,
  updateOrderStatusAdminApi,
} from '@/api/endpoints/orders.api';
import { OrderStatusBadge, PaymentMethodBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Skeleton } from '@/components/ui/Skeleton';
import { useAuthStore } from '@/store/useAuthStore';
import { toast } from '@/store/useToastStore';
import { FONTS, useAppTheme } from '@/theme/colors';
import type { OrderStatus } from '@/types/api.types';
import type { Order, OrderUserPopulated } from '@/types/order.types';
import { formatCurrency, formatDateTime } from '@/utils/formatters';

type OrdersFilterKey =
  | 'TO_CONFIRM'
  | 'CONFIRMED'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'ALL';

const FILTER_TABS: { key: OrdersFilterKey; label: string }[] = [
  { key: 'TO_CONFIRM', label: 'Por confirmar' },
  { key: 'CONFIRMED', label: 'Confirmados' },
  { key: 'OUT_FOR_DELIVERY', label: 'En camino' },
  { key: 'DELIVERED', label: 'Entregados' },
  { key: 'ALL', label: 'Todos' },
];

function confirmAction(title: string, message: string, onConfirm: () => void) {
  if (Platform.OS === 'web') {
    const g = globalThis as unknown as {
      window?: { confirm?: (msg: string) => boolean };
    };
    if (g.window?.confirm?.(`${title}\n\n${message}`)) {
      onConfirm();
    }
    return;
  }
  Alert.alert(title, message, [
    { text: 'Volver', style: 'cancel' },
    { text: 'Confirmar', style: 'destructive', onPress: onConfirm },
  ]);
}

function resolveUser(
  userField: Order['userId'] | Order['deliveryId'],
): OrderUserPopulated | null {
  if (userField && typeof userField === 'object' && '_id' in userField) {
    return userField as OrderUserPopulated;
  }
  return null;
}

export default function AdminOrdersScreen() {
  const colors = useAppTheme();
  const queryClient = useQueryClient();
  const { user: currentAdmin } = useAuthStore();

  const [filterKey, setFilterKey] = useState<OrdersFilterKey>('TO_CONFIRM');
  const [page, setPage] = useState(1);
  const [updatingOrderId, setUpdatingOrderId] = useState<string | null>(null);

  const backendStatusParam: OrderStatus | undefined =
    filterKey === 'OUT_FOR_DELIVERY' || filterKey === 'DELIVERED'
      ? filterKey
      : undefined;

  const { data, isLoading, isRefetching, refetch } = useQuery({
    queryKey: ['admin-orders', { filterKey, page }],
    queryFn: () =>
      getAllOrdersAdminApi({
        page: filterKey === 'TO_CONFIRM' || filterKey === 'CONFIRMED' ? 1 : page,
        limit: filterKey === 'TO_CONFIRM' || filterKey === 'CONFIRMED' ? 50 : 12,
        status: backendStatusParam,
      }),
    refetchInterval: 15_000,
  });

  const allFetchedOrders = data?.data ?? [];

  const filteredOrders = useMemo(() => {
    if (filterKey === 'TO_CONFIRM') {
      return allFetchedOrders.filter(
        (o) =>
          o.status === 'PAID' ||
          (o.status === 'PENDING' && o.paymentMethod === 'CASH_ON_DELIVERY') ||
          o.status === 'PENDING',
      );
    }
    if (filterKey === 'CONFIRMED') {
      return allFetchedOrders.filter(
        (o) => o.status === 'CONFIRMED' || o.status === 'PREPARING',
      );
    }
    return allFetchedOrders;
  }, [allFetchedOrders, filterKey]);

  const statusMutation = useMutation({
    mutationFn: ({
      orderId,
      status,
      deliveryId,
    }: {
      orderId: string;
      status: OrderStatus;
      deliveryId?: string;
    }) => updateOrderStatusAdminApi(orderId, status, deliveryId),
    onSuccess: (updated, vars) => {
      void queryClient.invalidateQueries({ queryKey: ['admin-orders'] });
      void queryClient.invalidateQueries({ queryKey: ['my-orders'] });
      void queryClient.invalidateQueries({ queryKey: ['delivery-available'] });
      const shortId = updated._id.slice(-6).toUpperCase();
      if (vars.status === 'PAID') {
        toast.success(`Pedido #${shortId} marcado como pagado`);
      } else if (vars.status === 'CONFIRMED') {
        toast.success(`Pedido #${shortId} confirmado`, {
          description: 'Listo para despacharlo a entrega.',
        });
      } else if (vars.status === 'OUT_FOR_DELIVERY') {
        toast.success(`Pedido #${shortId} en camino`, {
          description: 'El cliente ya recibió la notificación de despacho.',
        });
      } else if (vars.status === 'DELIVERED') {
        toast.success(`Pedido #${shortId} entregado`, {
          description:
            updated.paymentMethod === 'CASH_ON_DELIVERY'
              ? 'Pago en efectivo registrado automáticamente.'
              : 'Entrega completada correctamente.',
        });
      } else if (vars.status === 'CANCELLED') {
        toast.info(`Pedido #${shortId} cancelado`, {
          description: 'El stock de los productos fue restaurado.',
        });
      }
    },
    onError: (err) => {
      toast.error('No se pudo actualizar el pedido', {
        description: extractErrorMessage(err),
      });
    },
    onSettled: () => {
      setUpdatingOrderId(null);
    },
  });

  const handleConfirmOrder = (order: Order) => {
    setUpdatingOrderId(order._id);
    statusMutation.mutate({ orderId: order._id, status: 'CONFIRMED' });
  };

  const handleMarkPaidOrder = (order: Order) => {
    setUpdatingOrderId(order._id);
    statusMutation.mutate({ orderId: order._id, status: 'PAID' });
  };

  const handleDispatchOrder = (order: Order) => {
    setUpdatingOrderId(order._id);
    statusMutation.mutate({
      orderId: order._id,
      status: 'OUT_FOR_DELIVERY',
      deliveryId: currentAdmin?._id,
    });
  };

  const handleDeliverOrder = (order: Order) => {
    setUpdatingOrderId(order._id);
    statusMutation.mutate({ orderId: order._id, status: 'DELIVERED' });
  };

  const handleCancelOrder = (order: Order) => {
    const shortId = order._id.slice(-6).toUpperCase();
    confirmAction(
      `Cancelar pedido #${shortId}`,
      'El pedido pasará a CANCELADO y el inventario de sus productos será restaurado. ¿Deseas continuar?',
      () => {
        setUpdatingOrderId(order._id);
        statusMutation.mutate({ orderId: order._id, status: 'CANCELLED' });
      },
    );
  };

  const meta = data?.meta ?? { total: 0, page: 1, lastPage: 1 };
  const showPagination =
    filterKey !== 'TO_CONFIRM' &&
    filterKey !== 'CONFIRMED' &&
    meta.lastPage > 1;

  return (
    <View style={[styles.root, { backgroundColor: colors.bg }]}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={isRefetching}
            onRefresh={() => void refetch()}
            tintColor={colors.primary}
            colors={[colors.primary]}
          />
        }
        contentContainerStyle={styles.scrollContent}
      >
        <View style={styles.headerBlock}>
          <Text style={[styles.screenTitle, { color: colors.text }]}>
            Gestión y Despacho de Pedidos
          </Text>
          <Text style={[styles.screenSub, { color: colors.textSecondary }]}>
            Confirma, despacha tú mismo y marca como entregados los pedidos
            directamente desde tu celular.
          </Text>
        </View>

        {/* Píldoras de filtro */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterRow}
        >
          {FILTER_TABS.map((tab) => {
            const active = filterKey === tab.key;
            return (
              <Pressable
                key={tab.key}
                onPress={() => {
                  setFilterKey(tab.key);
                  setPage(1);
                }}
                style={[
                  styles.filterPill,
                  {
                    backgroundColor: active ? colors.primary : colors.surface,
                    borderColor: active ? colors.primary : colors.borderStrong,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.filterText,
                    { color: active ? '#FFFFFF' : colors.text },
                  ]}
                >
                  {tab.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {isLoading ? (
          <View style={styles.listStack}>
            {[1, 2, 3].map((k) => (
              <Skeleton key={k} height={190} borderRadius={20} />
            ))}
          </View>
        ) : filteredOrders.length === 0 ? (
          <EmptyState
            icon={ClipboardList}
            title="No hay pedidos en esta sección"
            description={
              filterKey === 'TO_CONFIRM'
                ? 'Estás al día. Cuando entren pedidos nuevos aparecerán aquí automáticamente.'
                : 'Prueba con otro filtro para ver el historial de pedidos.'
            }
            actionLabel="Actualizar ahora"
            onAction={() => void refetch()}
          />
        ) : (
          <View style={styles.listStack}>
            {filteredOrders.map((order) => {
              const shortId = order._id.slice(-6).toUpperCase();
              const client = resolveUser(order.userId);
              const rider = resolveUser(order.deliveryId);
              const transitions = getAllowedOrderTransitions(
                order.status,
                order.paymentMethod ?? 'MERCADOPAGO',
              );
              const canConfirm = transitions.includes('CONFIRMED');
              const canMarkPaid = transitions.includes('PAID');
              const canDispatch = transitions.includes('OUT_FOR_DELIVERY');
              const canDeliver = transitions.includes('DELIVERED');
              const canCancel = transitions.includes('CANCELLED');
              const isBusy =
                statusMutation.isPending && updatingOrderId === order._id;
              const isCash = order.paymentMethod === 'CASH_ON_DELIVERY';
              const awaitingMpPayment =
                order.status === 'PENDING' && !isCash;

              return (
                <View
                  key={order._id}
                  style={[
                    styles.card,
                    {
                      backgroundColor: colors.surface,
                      borderColor: canConfirm
                        ? colors.primaryBorder
                        : colors.border,
                    },
                  ]}
                >
                  {/* Encabezado */}
                  <View style={styles.cardTop}>
                    <View>
                      <Text style={[styles.orderCode, { color: colors.text }]}>
                        Pedido #{shortId}
                      </Text>
                      {order.createdAt ? (
                        <Text
                          style={[styles.orderDate, { color: colors.textMuted }]}
                        >
                          {formatDateTime(order.createdAt)}
                        </Text>
                      ) : null}
                    </View>
                    <OrderStatusBadge
                      status={order.status}
                      paymentMethod={order.paymentMethod}
                    />
                  </View>

                  {/* Cliente y Dirección */}
                  <View
                    style={[
                      styles.infoBox,
                      {
                        backgroundColor: colors.surfaceMuted,
                        borderColor: colors.border,
                      },
                    ]}
                  >
                    <View style={styles.infoLine}>
                      <UserIcon
                        size={14}
                        color={colors.textSecondary}
                        strokeWidth={2}
                      />
                      <Text style={[styles.infoStrong, { color: colors.text }]}>
                        {client?.name || 'Cliente'}
                      </Text>
                      {client?.phone ? (
                        <Pressable
                          accessibilityRole="button"
                          onPress={() =>
                            void Linking.openURL(`tel:${client.phone}`)
                          }
                          style={styles.phoneChip}
                        >
                          <Phone
                            size={12}
                            color={colors.primary}
                            strokeWidth={2.1}
                          />
                          <Text
                            style={[styles.phoneText, { color: colors.primary }]}
                          >
                            {client.phone}
                          </Text>
                        </Pressable>
                      ) : null}
                    </View>

                    <View style={styles.infoLine}>
                      <MapPin
                        size={14}
                        color={colors.primary}
                        strokeWidth={2.1}
                      />
                      <Text
                        numberOfLines={2}
                        style={[
                          styles.infoSub,
                          { color: colors.textSecondary },
                        ]}
                      >
                        {order.address}
                      </Text>
                    </View>
                  </View>

                  {/* Productos */}
                  <View style={styles.itemsBox}>
                    {order.items.map((item, idx) => (
                      <View key={`${order._id}-${idx}`} style={styles.itemRow}>
                        <Text
                          numberOfLines={1}
                          style={[styles.itemName, { color: colors.text }]}
                        >
                          {item.quantity}x {item.name}
                        </Text>
                        <Text
                          style={[
                            styles.itemPrice,
                            { color: colors.textSecondary },
                          ]}
                        >
                          {formatCurrency(item.price * item.quantity)}
                        </Text>
                      </View>
                    ))}
                  </View>

                  {/* Pago + Total */}
                  <View
                    style={[
                      styles.paymentFooter,
                      { borderTopColor: colors.border },
                    ]}
                  >
                    <PaymentMethodBadge
                      method={order.paymentMethod}
                      paymentStatus={order.paymentStatus}
                      compact
                    />
                    <Text style={[styles.totalText, { color: colors.primary }]}>
                      {formatCurrency(order.total)}
                    </Text>
                  </View>

                  {isCash && order.cashAmountGiven ? (
                    <View
                      style={[
                        styles.cashPill,
                        {
                          backgroundColor: colors.successSoft,
                          borderColor: colors.successBorder,
                        },
                      ]}
                    >
                      <Banknote
                        size={14}
                        color={colors.success}
                        strokeWidth={2.1}
                      />
                      <Text
                        style={[styles.cashPillText, { color: colors.success }]}
                      >
                        Paga con {formatCurrency(order.cashAmountGiven)} ·
                        Vueltas {formatCurrency(order.changeDue ?? 0)}
                      </Text>
                    </View>
                  ) : null}

                  {rider ? (
                    <View
                      style={[
                        styles.riderPill,
                        {
                          backgroundColor: colors.secondarySoft,
                          borderColor: colors.secondaryBorder,
                        },
                      ]}
                    >
                      <Bike
                        size={14}
                        color={colors.secondary}
                        strokeWidth={2.1}
                      />
                      <Text
                        style={[
                          styles.riderPillText,
                          { color: colors.secondary },
                        ]}
                      >
                        Despacha: {rider.name}
                        {rider.phone ? ` · ${rider.phone}` : ''}
                      </Text>
                    </View>
                  ) : order.status === 'CONFIRMED' ||
                    order.status === 'PREPARING' ? (
                    <View
                      style={[
                        styles.riderPill,
                        {
                          backgroundColor: colors.secondarySoft,
                          borderColor: colors.secondaryBorder,
                        },
                      ]}
                    >
                      <Truck
                        size={14}
                        color={colors.secondary}
                        strokeWidth={2.1}
                      />
                      <Text
                        style={[
                          styles.riderPillText,
                          { color: colors.secondary },
                        ]}
                      >
                        Confirmado · Listo para despachar a entrega
                      </Text>
                    </View>
                  ) : null}

                  {awaitingMpPayment ? (
                    <View
                      style={[
                        styles.riderPill,
                        {
                          backgroundColor: colors.warningSoft,
                          borderColor: colors.warningBorder,
                        },
                      ]}
                    >
                      <Clock
                        size={14}
                        color={colors.warning}
                        strokeWidth={2.1}
                      />
                      <Text
                        style={[styles.riderPillText, { color: colors.warning }]}
                      >
                        Esperando confirmación de pago en MercadoPago
                      </Text>
                    </View>
                  ) : null}

                  {/* Acciones rápidas de Admin Mobile */}
                  {canConfirm ||
                  canMarkPaid ||
                  canDispatch ||
                  canDeliver ||
                  canCancel ? (
                    <View style={styles.actionsRow}>
                      {canConfirm ? (
                        <View style={{ flex: 1 }}>
                          <Button
                            title="Confirmar Pedido"
                            variant="primary"
                            size="md"
                            fullWidth
                            loading={isBusy}
                            leftIcon={
                              <CheckCircle2
                                size={16}
                                color="#FFFFFF"
                                strokeWidth={2.3}
                              />
                            }
                            onPress={() => handleConfirmOrder(order)}
                          />
                        </View>
                      ) : null}

                      {!canConfirm && canMarkPaid ? (
                        <View style={{ flex: 1 }}>
                          <Button
                            title="Marcar Pagado"
                            variant="primary"
                            size="md"
                            fullWidth
                            loading={isBusy}
                            leftIcon={
                              <CheckCircle2
                                size={16}
                                color="#FFFFFF"
                                strokeWidth={2.3}
                              />
                            }
                            onPress={() => handleMarkPaidOrder(order)}
                          />
                        </View>
                      ) : null}

                      {canDispatch ? (
                        <View style={{ flex: 1 }}>
                          <Button
                            title="Despachar (yo mismo)"
                            variant="secondary"
                            size="md"
                            fullWidth
                            loading={isBusy}
                            leftIcon={
                              <Truck
                                size={16}
                                color="#FFFFFF"
                                strokeWidth={2.2}
                              />
                            }
                            onPress={() => handleDispatchOrder(order)}
                          />
                        </View>
                      ) : null}

                      {canDeliver ? (
                        <View style={{ flex: 1 }}>
                          <Button
                            title="Marcar Entregado"
                            variant="secondary"
                            size="md"
                            fullWidth
                            loading={isBusy}
                            leftIcon={
                              <CheckCircle2
                                size={16}
                                color="#FFFFFF"
                                strokeWidth={2.3}
                              />
                            }
                            onPress={() => handleDeliverOrder(order)}
                          />
                        </View>
                      ) : null}

                      {canCancel ? (
                        <Button
                          title="Cancelar"
                          variant="outline"
                          size="md"
                          disabled={isBusy}
                          leftIcon={
                            <XCircle
                              size={15}
                              color={colors.danger}
                              strokeWidth={2.2}
                            />
                          }
                          textStyle={{ color: colors.danger }}
                          onPress={() => handleCancelOrder(order)}
                        />
                      ) : null}
                    </View>
                  ) : null}
                </View>
              );
            })}
          </View>
        )}

        {showPagination ? (
          <View style={styles.paginationRow}>
            <Button
              title="Anterior"
              size="sm"
              variant="outline"
              disabled={page <= 1}
              leftIcon={
                <ChevronLeft size={15} color={colors.text} strokeWidth={2.2} />
              }
              onPress={() => setPage((p) => Math.max(1, p - 1))}
            />
            <Text style={[styles.pageText, { color: colors.textSecondary }]}>
              Página {meta.page} de {meta.lastPage}
            </Text>
            <Button
              title="Siguiente"
              size="sm"
              variant="outline"
              disabled={page >= meta.lastPage}
              rightIcon={
                <ChevronRight size={15} color={colors.text} strokeWidth={2.2} />
              }
              onPress={() => setPage((p) => Math.min(meta.lastPage, p + 1))}
            />
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  scrollContent: {
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 28,
    gap: 12,
  },
  headerBlock: { gap: 3 },
  screenTitle: {
    fontFamily: FONTS.heading,
    fontSize: 20,
  },
  screenSub: {
    fontFamily: FONTS.sans,
    fontSize: 12.5,
    lineHeight: 17.5,
  },
  filterRow: {
    gap: 8,
    paddingRight: 8,
  },
  filterPill: {
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 13,
    paddingVertical: 7,
  },
  filterText: {
    fontFamily: FONTS.sansSemi,
    fontSize: 12.5,
  },
  listStack: { gap: 12 },
  card: {
    borderRadius: 20,
    borderWidth: 1.2,
    padding: 15,
    gap: 10,
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  orderCode: {
    fontFamily: FONTS.heading,
    fontSize: 16,
  },
  orderDate: {
    fontFamily: FONTS.sans,
    fontSize: 11.5,
    marginTop: 1,
  },
  infoBox: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 10,
    gap: 6,
  },
  infoLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  infoStrong: {
    fontFamily: FONTS.sansBold,
    fontSize: 13,
  },
  phoneChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginLeft: 'auto',
  },
  phoneText: {
    fontFamily: FONTS.sansBold,
    fontSize: 12,
  },
  infoSub: {
    flex: 1,
    fontFamily: FONTS.sans,
    fontSize: 12,
    lineHeight: 16,
  },
  itemsBox: { gap: 4 },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  itemName: {
    flex: 1,
    fontFamily: FONTS.sansMedium,
    fontSize: 13,
  },
  itemPrice: {
    fontFamily: FONTS.sansSemi,
    fontSize: 12.5,
  },
  paymentFooter: {
    borderTopWidth: 1,
    paddingTop: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  totalText: {
    fontFamily: FONTS.heading,
    fontSize: 17.5,
  },
  cashPill: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 7,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  cashPillText: {
    fontFamily: FONTS.sansBold,
    fontSize: 12,
    flex: 1,
  },
  riderPill: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 7,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  riderPillText: {
    fontFamily: FONTS.sansSemi,
    fontSize: 12,
    flex: 1,
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 2,
  },
  paginationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4,
  },
  pageText: {
    fontFamily: FONTS.sansSemi,
    fontSize: 13,
  },
});
