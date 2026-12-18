import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Calendar, Pencil, Plus, Tag, Trash2, X } from 'lucide-react-native';
import React, { useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { extractErrorMessage } from '@/api/axios.client';
import {
  createCouponApi,
  deleteCouponApi,
  getCouponsApi,
  updateCouponApi,
} from '@/api/endpoints/coupons.api';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Input } from '@/components/ui/Input';
import { Skeleton } from '@/components/ui/Skeleton';
import { toast } from '@/store/useToastStore';
import { FONTS, useAppTheme } from '@/theme/colors';
import type { Coupon, DiscountType } from '@/types/order.types';
import { formatCurrency } from '@/utils/formatters';

function sanitizeNumber(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  return digits ? String(Number(digits)) : '';
}

function confirmDelete(title: string, message: string, onConfirm: () => void) {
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
    { text: 'Cancelar', style: 'cancel' },
    { text: 'Eliminar', style: 'destructive', onPress: onConfirm },
  ]);
}

function defaultExpirationDateString(): string {
  const d = new Date();
  d.setMonth(d.getMonth() + 3);
  return d.toISOString().slice(0, 10);
}

export default function AdminCouponsScreen() {
  const colors = useAppTheme();
  const queryClient = useQueryClient();

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Coupon | null>(null);
  const [code, setCode] = useState('');
  const [discountType, setDiscountType] = useState<DiscountType>('PERCENTAGE');
  const [discountValue, setDiscountValue] = useState('');
  const [minOrderAmount, setMinOrderAmount] = useState('');
  const [maxDiscountAmount, setMaxDiscountAmount] = useState('');
  const [usageLimit, setUsageLimit] = useState('');
  const [expirationDate, setExpirationDate] = useState(
    defaultExpirationDateString(),
  );
  const [isActive, setIsActive] = useState(true);

  const { data: coupons = [], isLoading, isRefetching, refetch } = useQuery({
    queryKey: ['admin-coupons'],
    queryFn: getCouponsApi,
  });

  const saveMutation = useMutation({
    mutationFn: () => {
      const isoExpiration = expirationDate.includes('T')
        ? expirationDate
        : new Date(`${expirationDate.trim()}T23:59:59-05:00`).toISOString();

      const payload = {
        code: code.trim().replace(/\s+/g, '').toUpperCase(),
        discountType,
        discountValue: Number(discountValue),
        minOrderAmount: minOrderAmount ? Number(minOrderAmount) : 0,
        ...(maxDiscountAmount
          ? { maxDiscountAmount: Number(maxDiscountAmount) }
          : editing
            ? { maxDiscountAmount: null }
            : {}),
        ...(usageLimit
          ? { usageLimit: Number(usageLimit) }
          : editing
            ? { usageLimit: null }
            : {}),
        expirationDate: isoExpiration,
        isActive,
      };

      return editing
        ? updateCouponApi(editing._id, payload)
        : createCouponApi(payload);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin-coupons'] });
      setModalOpen(false);
      setEditing(null);
      toast.success(editing ? 'Cupón actualizado' : 'Cupón creado');
    },
    onError: (err) => {
      toast.error('No se pudo guardar el cupón', {
        description: extractErrorMessage(err),
      });
    },
  });

  const toggleMutation = useMutation({
    mutationFn: ({ id, next }: { id: string; next: boolean }) =>
      updateCouponApi(id, { isActive: next }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin-coupons'] });
    },
    onError: (err) => {
      toast.error('No se pudo actualizar el estado del cupón', {
        description: extractErrorMessage(err),
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteCouponApi(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin-coupons'] });
      toast.info('Cupón eliminado');
    },
    onError: (err) => {
      toast.error('No se pudo eliminar el cupón', {
        description: extractErrorMessage(err),
      });
    },
  });

  const openCreate = () => {
    setEditing(null);
    setCode('');
    setDiscountType('PERCENTAGE');
    setDiscountValue('10');
    setMinOrderAmount('20000');
    setMaxDiscountAmount('');
    setUsageLimit('100');
    setExpirationDate(defaultExpirationDateString());
    setIsActive(true);
    setModalOpen(true);
  };

  const openEdit = (coupon: Coupon) => {
    setEditing(coupon);
    setCode(coupon.code);
    setDiscountType(coupon.discountType);
    setDiscountValue(String(coupon.discountValue));
    setMinOrderAmount(
      coupon.minOrderAmount ? String(coupon.minOrderAmount) : '',
    );
    setMaxDiscountAmount(
      coupon.maxDiscountAmount ? String(coupon.maxDiscountAmount) : '',
    );
    setUsageLimit(coupon.usageLimit ? String(coupon.usageLimit) : '');
    setExpirationDate(
      coupon.expirationDate
        ? coupon.expirationDate.slice(0, 10)
        : defaultExpirationDateString(),
    );
    setIsActive(Boolean(coupon.isActive));
    setModalOpen(true);
  };

  const handleSave = () => {
    if (!code.trim() || code.trim().length < 3) {
      toast.warning('Ingresa un código de cupón de al menos 3 caracteres');
      return;
    }
    const val = Number(discountValue);
    if (!discountValue || !Number.isFinite(val) || val <= 0) {
      toast.warning('Ingresa un valor de descuento mayor a 0');
      return;
    }
    if (discountType === 'PERCENTAGE' && val > 100) {
      toast.warning('El descuento porcentual no puede superar el 100%');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(expirationDate.trim())) {
      toast.warning('Usa el formato de fecha AAAA-MM-DD (ej. 2027-12-31)');
      return;
    }
    saveMutation.mutate();
  };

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
        <View style={styles.topRow}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.screenTitle, { color: colors.text }]}>
              Cupones ({coupons.length})
            </Text>
            <Text style={[styles.screenSub, { color: colors.textSecondary }]}>
              Códigos promocionales y límites de uso
            </Text>
          </View>
          <Button
            title="Nuevo"
            size="sm"
            leftIcon={<Plus size={15} color="#FFFFFF" strokeWidth={2.4} />}
            onPress={openCreate}
          />
        </View>

        {isLoading ? (
          <View style={styles.listStack}>
            {[1, 2, 3].map((k) => (
              <Skeleton key={k} height={118} borderRadius={18} />
            ))}
          </View>
        ) : coupons.length === 0 ? (
          <EmptyState
            icon={Tag}
            title="No hay cupones registrados"
            description="Crea promociones porcentuales o de monto fijo para tus clientes."
            actionLabel="Crear primer cupón"
            onAction={openCreate}
          />
        ) : (
          <View style={styles.listStack}>
            {coupons.map((coupon) => {
              const expired =
                coupon.expirationDate &&
                new Date(coupon.expirationDate).getTime() < Date.now();
              return (
                <View
                  key={coupon._id}
                  style={[
                    styles.card,
                    {
                      backgroundColor: colors.surface,
                      borderColor: colors.border,
                    },
                  ]}
                >
                  <View style={styles.cardTop}>
                    <View style={styles.codeRow}>
                      <View
                        style={[
                          styles.codeIcon,
                          { backgroundColor: colors.primarySoft },
                        ]}
                      >
                        <Tag size={15} color={colors.primary} strokeWidth={2.2} />
                      </View>
                      <View>
                        <Text style={[styles.codeText, { color: colors.text }]}>
                          {coupon.code}
                        </Text>
                        <Text
                          style={[
                            styles.valueText,
                            { color: colors.primary },
                          ]}
                        >
                          {coupon.discountType === 'PERCENTAGE'
                            ? `${coupon.discountValue}% de descuento`
                            : `${formatCurrency(coupon.discountValue)} de descuento`}
                        </Text>
                      </View>
                    </View>

                    {expired ? (
                      <Badge variant="danger">Vencido</Badge>
                    ) : coupon.isActive ? (
                      <Badge variant="success">Activo</Badge>
                    ) : (
                      <Badge variant="neutral">Inactivo</Badge>
                    )}
                  </View>

                  <View style={styles.metaRow}>
                    <Text
                      style={[styles.metaText, { color: colors.textSecondary }]}
                    >
                      Mínimo:{' '}
                      {formatCurrency(coupon.minOrderAmount ?? 0)}
                    </Text>
                    <Text
                      style={[styles.metaText, { color: colors.textSecondary }]}
                    >
                      Usos: {coupon.usedCount ?? 0}
                      {coupon.usageLimit ? ` / ${coupon.usageLimit}` : ' / ∞'}
                    </Text>
                    <View style={styles.expRow}>
                      <Calendar size={12} color={colors.textMuted} />
                      <Text
                        style={[
                          styles.metaText,
                          { color: colors.textSecondary },
                        ]}
                      >
                        Vence: {coupon.expirationDate?.slice(0, 10)}
                      </Text>
                    </View>
                  </View>

                  <View
                    style={[
                      styles.cardFooter,
                      { borderTopColor: colors.border },
                    ]}
                  >
                    <View style={styles.switchRow}>
                      <Switch
                        value={Boolean(coupon.isActive)}
                        trackColor={{
                          false: colors.borderStrong,
                          true: colors.success,
                        }}
                        thumbColor="#FFFFFF"
                        onValueChange={(next) =>
                          toggleMutation.mutate({ id: coupon._id, next })
                        }
                      />
                      <Text
                        style={[
                          styles.switchLabel,
                          { color: colors.textSecondary },
                        ]}
                      >
                        {coupon.isActive ? 'Habilitado' : 'Pausado'}
                      </Text>
                    </View>

                    <View style={styles.cardActions}>
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => openEdit(coupon)}
                        style={[
                          styles.iconBtn,
                          {
                            backgroundColor: colors.surfaceMuted,
                            borderColor: colors.borderStrong,
                          },
                        ]}
                      >
                        <Pencil size={15} color={colors.text} strokeWidth={2.1} />
                      </Pressable>
                      <Pressable
                        accessibilityRole="button"
                        onPress={() =>
                          confirmDelete(
                            'Eliminar cupón',
                            `¿Seguro que deseas eliminar el cupón "${coupon.code}"?`,
                            () => deleteMutation.mutate(coupon._id),
                          )
                        }
                        style={[
                          styles.iconBtn,
                          {
                            backgroundColor: colors.dangerSoft,
                            borderColor: colors.dangerBorder,
                          },
                        ]}
                      >
                        <Trash2
                          size={15}
                          color={colors.danger}
                          strokeWidth={2.1}
                        />
                      </Pressable>
                    </View>
                  </View>
                </View>
              );
            })}
          </View>
        )}
      </ScrollView>

      {/* Modal Crear / Editar Cupón */}
      <Modal
        visible={modalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setModalOpen(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.modalBackdrop}
        >
          <Pressable
            style={styles.modalDismiss}
            onPress={() => setModalOpen(false)}
          />
          <View
            style={[
              styles.modalSheet,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: colors.text }]}>
                {editing ? 'Editar Cupón' : 'Nuevo Cupón'}
              </Text>
              <Pressable onPress={() => setModalOpen(false)} hitSlop={8}>
                <X size={20} color={colors.textSecondary} />
              </Pressable>
            </View>

            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={styles.modalScroll}
            >
              <Input
                label="Código"
                value={code}
                onChangeText={(t) => setCode(t.toUpperCase())}
                autoCapitalize="characters"
                placeholder="Ej. BIENVENIDA20"
              />

              <View style={{ gap: 6 }}>
                <Text style={[styles.fieldLabel, { color: colors.text }]}>
                  Tipo de descuento
                </Text>
                <View style={styles.typeRow}>
                  {(
                    [
                      { key: 'PERCENTAGE', label: 'Porcentaje (%)' },
                      { key: 'FIXED', label: 'Monto fijo ($)' },
                    ] as const
                  ).map((opt) => {
                    const active = discountType === opt.key;
                    return (
                      <Pressable
                        key={opt.key}
                        onPress={() => setDiscountType(opt.key)}
                        style={[
                          styles.typeBtn,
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
                        <Text
                          style={[
                            styles.typeText,
                            {
                              color: active
                                ? colors.primaryText
                                : colors.textSecondary,
                            },
                          ]}
                        >
                          {opt.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <View style={styles.twoCols}>
                <View style={{ flex: 1 }}>
                  <Input
                    label={
                      discountType === 'PERCENTAGE'
                        ? 'Porcentaje (%)'
                        : 'Descuento ($)'
                    }
                    value={discountValue}
                    onChangeText={(t) => setDiscountValue(sanitizeNumber(t))}
                    keyboardType="numeric"
                    placeholder={discountType === 'PERCENTAGE' ? '20' : '5000'}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Input
                    label="Pedido mínimo ($)"
                    value={minOrderAmount}
                    onChangeText={(t) => setMinOrderAmount(sanitizeNumber(t))}
                    keyboardType="numeric"
                    placeholder="20000"
                  />
                </View>
              </View>

              <View style={styles.twoCols}>
                <View style={{ flex: 1 }}>
                  <Input
                    label="Tope descuento ($)"
                    value={maxDiscountAmount}
                    onChangeText={(t) => setMaxDiscountAmount(sanitizeNumber(t))}
                    keyboardType="numeric"
                    placeholder="Opcional"
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Input
                    label="Límite de usos"
                    value={usageLimit}
                    onChangeText={(t) => setUsageLimit(sanitizeNumber(t))}
                    keyboardType="numeric"
                    placeholder="100"
                  />
                </View>
              </View>

              <Input
                label="Fecha de expiración (AAAA-MM-DD)"
                value={expirationDate}
                onChangeText={setExpirationDate}
                placeholder="2027-12-31"
              />

              <View style={styles.modalSwitchRow}>
                <Text style={[styles.fieldLabel, { color: colors.text }]}>
                  Cupón activo
                </Text>
                <Switch
                  value={isActive}
                  trackColor={{
                    false: colors.borderStrong,
                    true: colors.success,
                  }}
                  thumbColor="#FFFFFF"
                  onValueChange={setIsActive}
                />
              </View>
            </ScrollView>

            <View style={styles.modalBtns}>
              <View style={{ flex: 1 }}>
                <Button
                  title="Cancelar"
                  variant="outline"
                  size="md"
                  fullWidth
                  onPress={() => setModalOpen(false)}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Button
                  title={editing ? 'Guardar' : 'Crear'}
                  variant="primary"
                  size="md"
                  fullWidth
                  loading={saveMutation.isPending}
                  onPress={handleSave}
                />
              </View>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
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
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  screenTitle: { fontFamily: FONTS.heading, fontSize: 20 },
  screenSub: { fontFamily: FONTS.sans, fontSize: 12.5, marginTop: 1 },
  listStack: { gap: 10 },
  card: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 13,
    gap: 9,
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  codeRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  codeIcon: {
    width: 36,
    height: 36,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  codeText: { fontFamily: FONTS.heading, fontSize: 15.5, letterSpacing: 0.6 },
  valueText: { fontFamily: FONTS.sansBold, fontSize: 12.5 },
  metaRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  metaText: { fontFamily: FONTS.sans, fontSize: 12 },
  expRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  cardFooter: {
    borderTopWidth: 1,
    paddingTop: 9,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  switchLabel: { fontFamily: FONTS.sansSemi, fontSize: 12 },
  cardActions: { flexDirection: 'row', gap: 7 },
  iconBtn: {
    width: 36,
    height: 36,
    borderRadius: 11,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(2,6,23,0.62)',
    justifyContent: 'flex-end',
  },
  modalDismiss: { flex: 1 },
  modalSheet: {
    maxHeight: '88%',
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    borderTopWidth: 1,
    padding: 18,
    gap: 12,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  modalTitle: { fontFamily: FONTS.heading, fontSize: 18 },
  modalScroll: { gap: 12, paddingBottom: 8 },
  fieldLabel: { fontFamily: FONTS.sansSemi, fontSize: 13 },
  typeRow: { flexDirection: 'row', gap: 8 },
  typeBtn: {
    flex: 1,
    minHeight: 42,
    borderRadius: 12,
    borderWidth: 1.3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  typeText: { fontFamily: FONTS.sansBold, fontSize: 12.5 },
  twoCols: { flexDirection: 'row', gap: 10 },
  modalSwitchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 4,
  },
  modalBtns: { flexDirection: 'row', gap: 10, paddingTop: 4 },
});
