import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as ImagePicker from 'expo-image-picker';
import {
  Camera,
  Package,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react-native';
import React, { useMemo, useState } from 'react';
import {
  Alert,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { extractErrorMessage } from '@/api/axios.client';
import { getCategoriesApi } from '@/api/endpoints/categories.api';
import {
  createProductApi,
  deleteProductApi,
  getProductsApi,
  updateProductApi,
} from '@/api/endpoints/products.api';
import { uploadImageToS3Api } from '@/api/endpoints/uploads.api';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Input } from '@/components/ui/Input';
import { Skeleton } from '@/components/ui/Skeleton';
import { useDebounce } from '@/hooks/useDebounce';
import { toast } from '@/store/useToastStore';
import { FONTS, useAppTheme } from '@/theme/colors';
import type { Category, Product } from '@/types/catalog.types';
import { formatCurrency } from '@/utils/formatters';
import { calculateUnitProfit, getProductStockState } from '@/utils/inventory';

function sanitizeNonNegativeIntegerInput(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (!digits) return '';
  return String(Number(digits));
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

function getCategoryIdString(cat: Product['categoryId']): string {
  if (!cat) return '';
  if (typeof cat === 'string') return cat;
  return cat._id;
}

function getCategoryName(
  cat: Product['categoryId'],
  map: Map<string, string>,
): string {
  if (cat && typeof cat === 'object' && 'name' in cat) {
    return (cat as Category).name;
  }
  if (typeof cat === 'string' && map.has(cat)) {
    return map.get(cat)!;
  }
  return 'Sin categoría';
}

export default function AdminProductsScreen() {
  const colors = useAppTheme();
  const queryClient = useQueryClient();

  const [searchInput, setSearchInput] = useState('');
  const debouncedSearch = useDebounce(searchInput.trim(), 300);
  const [selectedCatFilter, setSelectedCatFilter] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [priceStr, setPriceStr] = useState('');
  const [costStr, setCostStr] = useState('');
  const [stockStr, setStockStr] = useState('');
  const [lowStockStr, setLowStockStr] = useState('5');
  const [categoryId, setCategoryId] = useState('');
  const [available, setAvailable] = useState(true);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [uploadingImg, setUploadingImg] = useState(false);

  const { data: categoriesRes } = useQuery({
    queryKey: ['admin-categories'],
    queryFn: () => getCategoriesApi({ limit: 100 }),
  });

  const categories = useMemo(
    () => categoriesRes?.data ?? [],
    [categoriesRes?.data],
  );

  const categoryMap = useMemo(() => {
    const m = new Map<string, string>();
    categories.forEach((c) => m.set(c._id, c.name));
    return m;
  }, [categories]);

  const {
    data: productsRes,
    isLoading,
    isRefetching,
    refetch,
  } = useQuery({
    queryKey: [
      'admin-products',
      { search: debouncedSearch, categoryId: selectedCatFilter },
    ],
    queryFn: () =>
      getProductsApi({
        limit: 100,
        search: debouncedSearch || undefined,
        categoryId: selectedCatFilter || undefined,
        sortBy: 'createdAt',
        sortOrder: 'desc',
      }),
  });

  const products = productsRes?.data ?? [];

  const invalidateAll = () => {
    void queryClient.invalidateQueries({ queryKey: ['admin-products'] });
    void queryClient.invalidateQueries({ queryKey: ['products'] });
  };

  const saveMutation = useMutation({
    mutationFn: () => {
      const price = Number(priceStr || 0);
      const costPrice = Number(costStr || 0);
      const stock = Number(stockStr || 0);
      const lowStockThreshold = Math.max(1, Number(lowStockStr || 5));

      const payload = {
        name: name.trim(),
        description: description.trim() || 'Producto selecto DeliveryPro.',
        price,
        costPrice,
        stock,
        lowStockThreshold,
        available: stock > 0 ? available : false,
        categoryId,
        image: imageUrl,
      };

      return editing
        ? updateProductApi(editing._id, payload)
        : createProductApi(payload);
    },
    onSuccess: () => {
      invalidateAll();
      setModalOpen(false);
      setEditing(null);
      toast.success(editing ? 'Producto actualizado' : 'Producto creado');
    },
    onError: (err) => {
      toast.error('No se pudo guardar el producto', {
        description: extractErrorMessage(err),
      });
    },
  });

  const toggleMutation = useMutation({
    mutationFn: ({ id, next }: { id: string; next: boolean }) =>
      updateProductApi(id, { available: next }),
    onSuccess: () => {
      invalidateAll();
    },
    onError: (err) => {
      toast.error('No se pudo cambiar la disponibilidad', {
        description: extractErrorMessage(err),
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteProductApi(id),
    onSuccess: () => {
      invalidateAll();
      toast.info('Producto eliminado');
    },
    onError: (err) => {
      toast.error('No se pudo eliminar el producto', {
        description: extractErrorMessage(err),
      });
    },
  });

  const openCreate = () => {
    setEditing(null);
    setName('');
    setDescription('');
    setPriceStr('');
    setCostStr('');
    setStockStr('10');
    setLowStockStr('5');
    setCategoryId(categories[0]?._id ?? '');
    setAvailable(true);
    setImageUrl(null);
    setModalOpen(true);
  };

  const openEdit = (prod: Product) => {
    setEditing(prod);
    setName(prod.name);
    setDescription(prod.description ?? '');
    setPriceStr(String(prod.price ?? ''));
    setCostStr(String(prod.costPrice ?? 0));
    setStockStr(String(prod.stock ?? 0));
    setLowStockStr(String(prod.lowStockThreshold ?? 5));
    setCategoryId(getCategoryIdString(prod.categoryId) || categories[0]?._id || '');
    setAvailable(Boolean(prod.available));
    setImageUrl(prod.image ?? null);
    setModalOpen(true);
  };

  const handlePickImage = async () => {
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        toast.warning('Permiso de galería requerido para subir foto');
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [4, 3],
        quality: 0.65,
        base64: true,
      });

      if (result.canceled || !result.assets[0]) return;
      const asset = result.assets[0];
      setUploadingImg(true);

      const dataUrlFallback = asset.base64
        ? `data:${asset.mimeType || 'image/jpeg'};base64,${asset.base64}`
        : null;

      try {
        const uploaded = await uploadImageToS3Api(
          {
            uri: asset.uri,
            fileName: asset.fileName,
            mimeType: asset.mimeType,
            fileSize: asset.fileSize,
          },
          'products',
        );
        // Igual que en Web/Perfil: priorizamos DataURL optimizado para evitar 403 si S3 es privado
        setImageUrl(dataUrlFallback || uploaded.url);
        toast.success('Foto cargada correctamente');
      } catch (uploadErr) {
        if (dataUrlFallback) {
          setImageUrl(dataUrlFallback);
          toast.info('Foto preparada para guardar');
        } else {
          throw uploadErr;
        }
      }
    } catch (error) {
      toast.error('No se pudo subir la foto', {
        description: extractErrorMessage(error),
      });
    } finally {
      setUploadingImg(false);
    }
  };

  const handleSave = () => {
    if (!name.trim()) {
      toast.warning('Ingresa el nombre del producto');
      return;
    }
    const price = Number(priceStr);
    if (!priceStr || !Number.isFinite(price) || price <= 0) {
      toast.warning('Ingresa un precio de venta válido mayor a 0');
      return;
    }
    if (!categoryId) {
      toast.warning('Selecciona una categoría (crea una primero si no hay)');
      return;
    }
    saveMutation.mutate();
  };

  const previewProfit = calculateUnitProfit(
    Number(priceStr || 0),
    Number(costStr || 0),
  );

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
              Productos ({products.length})
            </Text>
            <Text style={[styles.screenSub, { color: colors.textSecondary }]}>
              Precios, costos, stock y disponibilidad
            </Text>
          </View>
          <Button
            title="Nuevo"
            size="sm"
            leftIcon={<Plus size={15} color="#FFFFFF" strokeWidth={2.4} />}
            onPress={openCreate}
          />
        </View>

        {/* Buscador */}
        <View
          style={[
            styles.searchBox,
            { backgroundColor: colors.surface, borderColor: colors.borderStrong },
          ]}
        >
          <Search size={16} color={colors.textMuted} />
          <TextInput
            value={searchInput}
            onChangeText={setSearchInput}
            placeholder="Buscar producto..."
            placeholderTextColor={colors.textMuted}
            style={[styles.searchInput, { color: colors.text }]}
          />
          {searchInput ? (
            <Pressable onPress={() => setSearchInput('')} hitSlop={8}>
              <X size={16} color={colors.textMuted} />
            </Pressable>
          ) : null}
        </View>

        {/* Filtro por Categoría */}
        {categories.length > 0 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.filterRow}
          >
            <Pressable
              onPress={() => setSelectedCatFilter('')}
              style={[
                styles.filterPill,
                {
                  backgroundColor: !selectedCatFilter
                    ? colors.primary
                    : colors.surface,
                  borderColor: !selectedCatFilter
                    ? colors.primary
                    : colors.borderStrong,
                },
              ]}
            >
              <Text
                style={[
                  styles.filterText,
                  { color: !selectedCatFilter ? '#FFFFFF' : colors.text },
                ]}
              >
                Todas
              </Text>
            </Pressable>

            {categories.map((cat) => {
              const active = selectedCatFilter === cat._id;
              return (
                <Pressable
                  key={cat._id}
                  onPress={() => setSelectedCatFilter(cat._id)}
                  style={[
                    styles.filterPill,
                    {
                      backgroundColor: active ? colors.primary : colors.surface,
                      borderColor: active
                        ? colors.primary
                        : colors.borderStrong,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.filterText,
                      { color: active ? '#FFFFFF' : colors.text },
                    ]}
                  >
                    {cat.name}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : null}

        {isLoading ? (
          <View style={styles.listStack}>
            {[1, 2, 3].map((k) => (
              <Skeleton key={k} height={130} borderRadius={18} />
            ))}
          </View>
        ) : products.length === 0 ? (
          <EmptyState
            icon={Package}
            title="No hay productos"
            description="Crea tu primer producto o limpia los filtros de búsqueda."
            actionLabel="Crear producto"
            onAction={openCreate}
          />
        ) : (
          <View style={styles.listStack}>
            {products.map((prod) => {
              const stockState = getProductStockState(prod);
              const { unitProfit, marginPercent } = calculateUnitProfit(
                prod.price,
                prod.costPrice ?? 0,
              );

              return (
                <View
                  key={prod._id}
                  style={[
                    styles.card,
                    {
                      backgroundColor: stockState.isOutOfStock
                        ? colors.surfaceMuted
                        : colors.surface,
                      borderColor: colors.border,
                    },
                  ]}
                >
                  <View style={styles.prodRow}>
                    <View style={styles.thumbWrap}>
                      {prod.image ? (
                        <Image
                          source={{ uri: prod.image }}
                          style={[
                            styles.thumb,
                            stockState.isOutOfStock && { opacity: 0.55 },
                            stockState.isOutOfStock &&
                              (Platform.OS === 'web'
                                ? ({ filter: 'grayscale(100%)' } as object)
                                : { filter: [{ grayscale: 1 }] }),
                          ]}
                        />
                      ) : (
                        <View
                          style={[
                            styles.thumbFallback,
                            { backgroundColor: colors.primarySoft },
                          ]}
                        >
                          <Package size={20} color={colors.primary} />
                        </View>
                      )}
                    </View>

                    <View style={{ flex: 1, gap: 3 }}>
                      <Text
                        numberOfLines={1}
                        style={[
                          styles.prodName,
                          {
                            color: stockState.isOutOfStock
                              ? colors.textMuted
                              : colors.text,
                          },
                        ]}
                      >
                        {prod.name}
                      </Text>

                      <View style={styles.badgeWrap}>
                        <Badge variant="neutral">
                          {getCategoryName(prod.categoryId, categoryMap)}
                        </Badge>
                        {stockState.isOutOfStock ? (
                          <Badge variant="danger">Agotado (0)</Badge>
                        ) : stockState.isLowStock ? (
                          <Badge variant="warning">
                            Stock: {stockState.stock}
                          </Badge>
                        ) : (
                          <Badge variant="success">
                            Stock: {stockState.stock ?? '—'}
                          </Badge>
                        )}
                      </View>

                      <Text
                        style={[
                          styles.financeLine,
                          { color: colors.textSecondary },
                        ]}
                      >
                        Venta{' '}
                        <Text
                          style={{
                            fontFamily: FONTS.sansBold,
                            color: colors.text,
                          }}
                        >
                          {formatCurrency(prod.price)}
                        </Text>{' '}
                        · Costo {formatCurrency(prod.costPrice ?? 0)} · +
                        {formatCurrency(unitProfit)} ({marginPercent}%)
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
                        value={Boolean(prod.available)}
                        trackColor={{
                          false: colors.borderStrong,
                          true: colors.success,
                        }}
                        thumbColor="#FFFFFF"
                        onValueChange={(next) => {
                          if (next && (prod.stock ?? 0) <= 0) {
                            toast.warning(
                              'Repón el stock del producto (Editar) antes de activarlo.',
                            );
                            return;
                          }
                          toggleMutation.mutate({ id: prod._id, next });
                        }}
                      />
                      <Text
                        style={[
                          styles.switchLabel,
                          {
                            color: prod.available
                              ? colors.success
                              : colors.textMuted,
                          },
                        ]}
                      >
                        {prod.available ? 'Disponible' : 'Oculto / Agotado'}
                      </Text>
                    </View>

                    <View style={styles.cardActions}>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Editar ${prod.name}`}
                        onPress={() => openEdit(prod)}
                        style={[
                          styles.iconBtn,
                          {
                            backgroundColor: colors.surfaceMuted,
                            borderColor: colors.borderStrong,
                          },
                        ]}
                      >
                        <Pencil
                          size={15}
                          color={colors.text}
                          strokeWidth={2.1}
                        />
                      </Pressable>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Eliminar ${prod.name}`}
                        onPress={() =>
                          confirmDelete(
                            'Eliminar producto',
                            `¿Seguro que deseas eliminar "${prod.name}"?`,
                            () => deleteMutation.mutate(prod._id),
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

      {/* Modal Crear / Editar Producto */}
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
                {editing ? 'Editar Producto' : 'Nuevo Producto'}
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
              {/* Foto del producto */}
              <View
                style={[
                  styles.photoBar,
                  {
                    backgroundColor: colors.surfaceMuted,
                    borderColor: colors.border,
                  },
                ]}
              >
                {imageUrl ? (
                  <Image
                    source={{ uri: imageUrl }}
                    style={styles.photoPreview}
                  />
                ) : (
                  <View
                    style={[
                      styles.photoPreview,
                      styles.photoEmpty,
                      { backgroundColor: colors.primarySoft },
                    ]}
                  >
                    <Camera size={20} color={colors.primary} />
                  </View>
                )}

                <View style={{ flex: 1, gap: 6 }}>
                  <Text style={[styles.photoTitle, { color: colors.text }]}>
                    Imagen del producto
                  </Text>
                  <View style={styles.photoBtns}>
                    <Button
                      title={imageUrl ? 'Cambiar foto' : 'Subir foto'}
                      size="sm"
                      variant="outline"
                      loading={uploadingImg}
                      onPress={() => void handlePickImage()}
                    />
                    {imageUrl ? (
                      <Button
                        title="Quitar"
                        size="sm"
                        variant="ghost"
                        textStyle={{ color: colors.danger }}
                        onPress={() => setImageUrl(null)}
                      />
                    ) : null}
                  </View>
                </View>
              </View>

              <Input
                label="Nombre del producto"
                value={name}
                onChangeText={setName}
                placeholder="Ej. Queso Doble Crema 500g"
              />

              <Input
                label="Descripción"
                value={description}
                onChangeText={setDescription}
                placeholder="Descripción detallada del producto"
                multiline
                numberOfLines={3}
              />

              {/* Selector de Categoría */}
              <View style={{ gap: 6 }}>
                <Text style={[styles.fieldLabel, { color: colors.text }]}>
                  Categoría
                </Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.catChips}
                >
                  {categories.map((cat) => {
                    const active = categoryId === cat._id;
                    return (
                      <Pressable
                        key={cat._id}
                        onPress={() => setCategoryId(cat._id)}
                        style={[
                          styles.filterPill,
                          {
                            backgroundColor: active
                              ? colors.primary
                              : colors.surfaceMuted,
                            borderColor: active
                              ? colors.primary
                              : colors.borderStrong,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.filterText,
                            { color: active ? '#FFFFFF' : colors.text },
                          ]}
                        >
                          {cat.name}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              </View>

              {/* Precio venta y costo */}
              <View style={styles.twoCols}>
                <View style={{ flex: 1 }}>
                  <Input
                    label="Precio venta ($)"
                    value={priceStr}
                    onChangeText={(t) =>
                      setPriceStr(sanitizeNonNegativeIntegerInput(t))
                    }
                    keyboardType="numeric"
                    placeholder="55000"
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Input
                    label="Costo compra ($)"
                    value={costStr}
                    onChangeText={(t) =>
                      setCostStr(sanitizeNonNegativeIntegerInput(t))
                    }
                    keyboardType="numeric"
                    placeholder="38000"
                  />
                </View>
              </View>

              {/* Calculadora de ganancia unitaria en vivo */}
              <View
                style={[
                  styles.profitPill,
                  {
                    backgroundColor:
                      previewProfit.unitProfit >= 0
                        ? colors.successSoft
                        : colors.dangerSoft,
                    borderColor:
                      previewProfit.unitProfit >= 0
                        ? colors.successBorder
                        : colors.dangerBorder,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.profitText,
                    {
                      color:
                        previewProfit.unitProfit >= 0
                          ? colors.success
                          : colors.danger,
                    },
                  ]}
                >
                  Ganancia unitaria: {formatCurrency(previewProfit.unitProfit)}{' '}
                  ({previewProfit.marginPercent}%)
                </Text>
              </View>

              {/* Stock y Umbral de stock bajo */}
              <View style={styles.twoCols}>
                <View style={{ flex: 1 }}>
                  <Input
                    label="Stock actual"
                    value={stockStr}
                    onChangeText={(t) => {
                      const next = sanitizeNonNegativeIntegerInput(t);
                      const prevNum = Number(stockStr || 0);
                      const nextNum = Number(next || 0);
                      setStockStr(next);
                      if (prevNum === 0 && nextNum > 0) {
                        setAvailable(true);
                      } else if (nextNum === 0) {
                        setAvailable(false);
                      }
                    }}
                    keyboardType="numeric"
                    placeholder="10"
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Input
                    label="Alerta stock bajo"
                    value={lowStockStr}
                    onChangeText={(t) =>
                      setLowStockStr(sanitizeNonNegativeIntegerInput(t))
                    }
                    keyboardType="numeric"
                    placeholder="5"
                  />
                </View>
              </View>

              {/* Switch disponibilidad */}
              <View style={styles.modalSwitchRow}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.fieldLabel, { color: colors.text }]}>
                    Disponible en tienda
                  </Text>
                  <Text
                    style={[styles.switchHint, { color: colors.textMuted }]}
                  >
                    Si el stock es 0 se desactiva automáticamente
                  </Text>
                </View>
                <Switch
                  value={Number(stockStr || 0) > 0 && available}
                  disabled={Number(stockStr || 0) <= 0}
                  trackColor={{
                    false: colors.borderStrong,
                    true: colors.success,
                  }}
                  thumbColor="#FFFFFF"
                  onValueChange={setAvailable}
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
                  disabled={uploadingImg}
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
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 12,
    minHeight: 44,
  },
  searchInput: { flex: 1, fontFamily: FONTS.sans, fontSize: 14 },
  filterRow: { gap: 8, paddingRight: 8 },
  filterPill: {
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  filterText: { fontFamily: FONTS.sansSemi, fontSize: 12 },
  listStack: { gap: 11 },
  card: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 13,
    gap: 10,
  },
  prodRow: {
    flexDirection: 'row',
    gap: 11,
  },
  thumbWrap: { width: 64, height: 64 },
  thumb: { width: 64, height: 64, borderRadius: 13 },
  thumbFallback: {
    width: 64,
    height: 64,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  prodName: { fontFamily: FONTS.headingSemi, fontSize: 15 },
  badgeWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  financeLine: { fontFamily: FONTS.sans, fontSize: 11.5, marginTop: 2 },
  cardFooter: {
    borderTopWidth: 1,
    paddingTop: 9,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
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
    maxHeight: '90%',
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
  photoBar: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },
  photoPreview: { width: 58, height: 58, borderRadius: 12 },
  photoEmpty: { alignItems: 'center', justifyContent: 'center' },
  photoTitle: { fontFamily: FONTS.sansSemi, fontSize: 13 },
  photoBtns: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  fieldLabel: { fontFamily: FONTS.sansSemi, fontSize: 13 },
  catChips: { gap: 7, paddingVertical: 2 },
  twoCols: { flexDirection: 'row', gap: 10 },
  profitPill: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  profitText: { fontFamily: FONTS.sansBold, fontSize: 12.5 },
  modalSwitchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingVertical: 4,
  },
  switchHint: { fontFamily: FONTS.sans, fontSize: 11.5, marginTop: 1 },
  modalBtns: { flexDirection: 'row', gap: 10, paddingTop: 4 },
});
