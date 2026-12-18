import { useQuery } from '@tanstack/react-query';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import {
  ArrowUpDown,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Search,
  Sparkles,
  Store,
  UtensilsCrossed,
  X,
} from 'lucide-react-native';
import React, { useMemo, useState } from 'react';
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { getCategoriesApi } from '@/api/endpoints/categories.api';
import { getProductsApi } from '@/api/endpoints/products.api';
import { ProductCard } from '@/components/catalog/ProductCard';
import { ProductDetailModal } from '@/components/catalog/ProductDetailModal';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Skeleton } from '@/components/ui/Skeleton';
import { useCartMutations } from '@/hooks/useCartMutations';
import { useDebounce } from '@/hooks/useDebounce';
import { useAuthStore } from '@/store/useAuthStore';
import { toast } from '@/store/useToastStore';
import { FONTS, useAppTheme } from '@/theme/colors';
import type {
  Product,
  ProductSortBy,
  SortOrder,
} from '@/types/catalog.types';

type SortOptionKey = 'recent' | 'price_asc' | 'price_desc' | 'name_asc';

const SORT_OPTIONS: {
  key: SortOptionKey;
  label: string;
  sortBy: ProductSortBy;
  sortOrder: SortOrder;
}[] = [
  {
    key: 'recent',
    label: 'Más recientes',
    sortBy: 'createdAt',
    sortOrder: 'desc',
  },
  {
    key: 'price_asc',
    label: 'Menor precio',
    sortBy: 'price',
    sortOrder: 'asc',
  },
  {
    key: 'price_desc',
    label: 'Mayor precio',
    sortBy: 'price',
    sortOrder: 'desc',
  },
  {
    key: 'name_asc',
    label: 'Nombre A-Z',
    sortBy: 'name',
    sortOrder: 'asc',
  },
];

export default function CatalogScreen() {
  const router = useRouter();
  const colors = useAppTheme();
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);

  const [searchInput, setSearchInput] = useState('');
  const debouncedSearch = useDebounce(searchInput.trim(), 350);
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('');
  const [onlyAvailable, setOnlyAvailable] = useState(false);
  const [sortKey, setSortKey] = useState<SortOptionKey>('recent');
  const [page, setPage] = useState(1);
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [addingProductId, setAddingProductId] = useState<string | null>(null);

  const currentSort =
    SORT_OPTIONS.find((s) => s.key === sortKey) ?? SORT_OPTIONS[0];

  const { data: categoriesRes } = useQuery({
    queryKey: ['categories'],
    queryFn: () => getCategoriesApi({ limit: 50 }),
  });

  const categories = useMemo(
    () => categoriesRes?.data ?? [],
    [categoriesRes?.data],
  );

  const categoryMap = useMemo(() => {
    const map = new Map<string, string>();
    categories.forEach((cat) => map.set(cat._id, cat.name));
    return map;
  }, [categories]);

  const {
    data: productsRes,
    isLoading,
    isRefetching,
    isError,
    refetch,
  } = useQuery({
    queryKey: [
      'products',
      {
        page,
        search: debouncedSearch,
        categoryId: selectedCategoryId,
        onlyAvailable,
        sortBy: currentSort.sortBy,
        sortOrder: currentSort.sortOrder,
      },
    ],
    queryFn: () =>
      getProductsApi({
        page,
        limit: 12,
        search: debouncedSearch || undefined,
        categoryId: selectedCategoryId || undefined,
        available: onlyAvailable ? true : undefined,
        sortBy: currentSort.sortBy,
        sortOrder: currentSort.sortOrder,
      }),
  });

  const products = useMemo(
    () => productsRes?.data ?? [],
    [productsRes?.data],
  );
  const meta = productsRes?.meta ?? { total: 0, page: 1, lastPage: 1 };

  const productRows = useMemo(() => {
    const rows: Product[][] = [];
    for (let i = 0; i < products.length; i += 2) {
      rows.push(products.slice(i, i + 2));
    }
    return rows;
  }, [products]);

  const { addMutation } = useCartMutations({
    onAddSuccess: (_cart, vars) => {
      toast.success('Agregado al carrito', {
        description: vars.product
          ? `${vars.quantity}x ${vars.product.name}`
          : 'Producto añadido a tu bolsa',
      });
    },
  });

  const handleAddToCart = (product: Product, quantity = 1) => {
    if (!isAuthenticated) {
      toast.info('Inicia sesión para comprar', {
        description: 'Ingresa a tu cuenta para armar tu carrito de compras.',
      });
      setSelectedProduct(null);
      router.push('/(auth)/login');
      return;
    }

    setAddingProductId(product._id);
    addMutation.mutate(
      { productId: product._id, quantity, product },
      {
        onSettled: () => setAddingProductId(null),
      },
    );
  };

  const resetFilters = () => {
    setSearchInput('');
    setSelectedCategoryId('');
    setOnlyAvailable(false);
    setSortKey('recent');
    setPage(1);
  };

  const resolveProductCategory = (prod: Product) => {
    if (typeof prod.categoryId === 'string') {
      return categoryMap.get(prod.categoryId);
    }
    if (prod.categoryId && typeof prod.categoryId === 'object') {
      return prod.categoryId.name;
    }
    return undefined;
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
        {/* Hero Banner Compacto: deja los productos visibles desde el inicio */}
        <LinearGradient
          colors={['#EA580C', '#F97316', '#DC2626']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.hero}
        >
          <View style={styles.heroTopRow}>
            <View style={styles.heroTitleRow}>
              <UtensilsCrossed size={15} color="#FFFFFF" strokeWidth={2.3} />
              <Text numberOfLines={1} style={styles.heroTitle}>
                Quesos y charcutería
              </Text>
            </View>
            <View style={styles.heroEtaPill}>
              <Clock size={11} color="#FFFFFF" strokeWidth={2.3} />
              <Text style={styles.heroEtaText}>~30 min</Text>
            </View>
          </View>

          <Text numberOfLines={1} style={styles.heroSubtitle}>
            Cadena de frío · Pago online o contraentrega
          </Text>

          {/* Barra de búsqueda compacta integrada en el Hero */}
          <View style={styles.searchBox}>
            <Search size={16} color="#64748B" strokeWidth={2.2} />
            <TextInput
              value={searchInput}
              onChangeText={(txt) => {
                setSearchInput(txt);
                setPage(1);
              }}
              placeholder="Buscar queso, jamón, salami, tablas..."
              placeholderTextColor="#94A3B8"
              returnKeyType="search"
              style={styles.searchInput}
            />
            {searchInput ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Limpiar búsqueda"
                onPress={() => {
                  setSearchInput('');
                  setPage(1);
                }}
                style={styles.clearSearchBtn}
              >
                <X size={15} color="#64748B" strokeWidth={2.2} />
              </Pressable>
            ) : null}
          </View>
        </LinearGradient>

        {/* Píldoras horizontales de Categorías y Filtros */}
        <View style={styles.sectionBlock}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.categoriesScroll}
          >
            <Pressable
              onPress={() => {
                setSelectedCategoryId('');
                setPage(1);
              }}
              style={[
                styles.catChip,
                {
                  backgroundColor:
                    selectedCategoryId === '' ? colors.primary : colors.surface,
                  borderColor:
                    selectedCategoryId === ''
                      ? colors.primary
                      : colors.borderStrong,
                },
              ]}
            >
              <Sparkles
                size={12}
                color={
                  selectedCategoryId === '' ? '#FFFFFF' : colors.textSecondary
                }
                strokeWidth={2.1}
              />
              <Text
                style={[
                  styles.catChipText,
                  {
                    color: selectedCategoryId === '' ? '#FFFFFF' : colors.text,
                  },
                ]}
              >
                Todos
              </Text>
            </Pressable>

            {categories.map((cat) => {
              const active = selectedCategoryId === cat._id;
              return (
                <Pressable
                  key={cat._id}
                  onPress={() => {
                    setSelectedCategoryId(active ? '' : cat._id);
                    setPage(1);
                  }}
                  style={[
                    styles.catChip,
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
                      styles.catChipText,
                      { color: active ? '#FFFFFF' : colors.text },
                    ]}
                  >
                    {cat.name}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>

          {/* Barra de Filtros: Disponibles + Ordenamiento */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.filtersRow}
          >
            <Pressable
              onPress={() => {
                setOnlyAvailable((v) => !v);
                setPage(1);
              }}
              style={[
                styles.filterChip,
                {
                  backgroundColor: onlyAvailable
                    ? colors.successSoft
                    : colors.surface,
                  borderColor: onlyAvailable
                    ? colors.successBorder
                    : colors.border,
                },
              ]}
            >
              <CheckCircle2
                size={12}
                color={onlyAvailable ? colors.success : colors.textMuted}
                strokeWidth={2.2}
              />
              <Text
                style={[
                  styles.filterChipText,
                  {
                    color: onlyAvailable
                      ? colors.success
                      : colors.textSecondary,
                  },
                ]}
              >
                Solo disponibles
              </Text>
            </Pressable>

            {SORT_OPTIONS.map((opt) => {
              const active = sortKey === opt.key;
              return (
                <Pressable
                  key={opt.key}
                  onPress={() => {
                    setSortKey(opt.key);
                    setPage(1);
                  }}
                  style={[
                    styles.filterChip,
                    {
                      backgroundColor: active
                        ? colors.primarySoft
                        : colors.surface,
                      borderColor: active
                        ? colors.primaryBorder
                        : colors.border,
                    },
                  ]}
                >
                  <ArrowUpDown
                    size={11}
                    color={active ? colors.primaryText : colors.textMuted}
                    strokeWidth={2.1}
                  />
                  <Text
                    style={[
                      styles.filterChipText,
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
          </ScrollView>
        </View>

        {/* Encabezado de resultados */}
        <View style={styles.resultsHeader}>
          <Text style={[styles.resultsTitle, { color: colors.text }]}>
            Catálogo
          </Text>
          <Text style={[styles.resultsCount, { color: colors.textMuted }]}>
            {meta.total} {meta.total === 1 ? 'producto' : 'productos'}
          </Text>
        </View>

        {/* Grid de Productos 2 columnas / Estados */}
        {isLoading ? (
          <View style={styles.gridContainer}>
            {[0, 1].map((rowIdx) => (
              <View key={rowIdx} style={styles.gridRow}>
                {[0, 1].map((colIdx) => (
                  <View
                    key={colIdx}
                    style={[
                      styles.gridCol,
                      styles.skeletonCard,
                      {
                        backgroundColor: colors.surface,
                        borderColor: colors.border,
                      },
                    ]}
                  >
                    <Skeleton height={135} borderRadius={12} />
                    <Skeleton
                      width="45%"
                      height={11}
                      style={{ marginTop: 10 }}
                    />
                    <Skeleton
                      width="85%"
                      height={16}
                      style={{ marginTop: 6 }}
                    />
                    <Skeleton
                      width="55%"
                      height={18}
                      style={{ marginTop: 10 }}
                    />
                    <Skeleton
                      width="100%"
                      height={34}
                      borderRadius={10}
                      style={{ marginTop: 8 }}
                    />
                  </View>
                ))}
              </View>
            ))}
          </View>
        ) : isError ? (
          <EmptyState
            icon={Store}
            title="No pudimos cargar el catálogo"
            description="Verifica que el servidor NestJS esté encendido en tu computador y que ambos dispositivos estén en la misma red Wi-Fi."
            actionLabel="Reintentar conexión"
            onAction={() => void refetch()}
          />
        ) : products.length === 0 ? (
          <EmptyState
            icon={Search}
            title="No encontramos productos"
            description="Prueba con otro término de búsqueda o limpia los filtros activos para explorar todo el catálogo."
            actionLabel="Limpiar filtros"
            onAction={resetFilters}
          />
        ) : (
          <View style={styles.gridContainer}>
            {productRows.map((row, rowIndex) => (
              <View
                key={row.map((item) => item._id).join('-') || String(rowIndex)}
                style={styles.gridRow}
              >
                {row.map((prod) => (
                  <View key={prod._id} style={styles.gridCol}>
                    <ProductCard
                      product={prod}
                      categoryName={resolveProductCategory(prod)}
                      isAdding={
                        addMutation.isPending && addingProductId === prod._id
                      }
                      onAddToCart={(p) => handleAddToCart(p, 1)}
                      onViewDetail={(p) => setSelectedProduct(p)}
                    />
                  </View>
                ))}
                {row.length === 1 ? <View style={styles.gridCol} /> : null}
              </View>
            ))}
          </View>
        )}

        {/* Paginación */}
        {meta.lastPage > 1 ? (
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

            <Text style={[styles.pageLabel, { color: colors.textSecondary }]}>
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

      {/* Modal de Detalle y Reseñas */}
      <ProductDetailModal
        product={selectedProduct}
        categoryName={
          selectedProduct ? resolveProductCategory(selectedProduct) : undefined
        }
        isAdding={
          Boolean(selectedProduct) &&
          addMutation.isPending &&
          addingProductId === selectedProduct?._id
        }
        onClose={() => setSelectedProduct(null)}
        onAddToCart={(prod, qty) => {
          handleAddToCart(prod, qty);
          setSelectedProduct(null);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 14,
    paddingTop: 2,
    paddingBottom: 24,
    gap: 10,
  },
  hero: {
    borderRadius: 18,
    paddingHorizontal: 13,
    paddingVertical: 11,
    gap: 6,
  },
  heroTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  heroTitleRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  heroTitle: {
    flex: 1,
    color: '#FFFFFF',
    fontFamily: FONTS.heading,
    fontSize: 16.5,
    lineHeight: 21,
  },
  heroEtaPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(15, 23, 42, 0.22)',
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  heroEtaText: {
    color: '#FFFFFF',
    fontFamily: FONTS.sansBold,
    fontSize: 10.5,
  },
  heroSubtitle: {
    color: 'rgba(255,255,255,0.9)',
    fontFamily: FONTS.sansMedium,
    fontSize: 12,
    lineHeight: 16,
  },
  searchBox: {
    marginTop: 2,
    minHeight: 40,
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    paddingHorizontal: 11,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  searchInput: {
    flex: 1,
    paddingVertical: 7,
    fontFamily: FONTS.sansMedium,
    fontSize: 13.5,
    color: '#0F172A',
  },
  clearSearchBtn: {
    padding: 4,
  },
  sectionBlock: {
    gap: 7,
  },
  categoriesScroll: {
    gap: 7,
    paddingRight: 8,
  },
  catChip: {
    minHeight: 33,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  catChipText: {
    fontFamily: FONTS.sansSemi,
    fontSize: 12.5,
  },
  filtersRow: {
    gap: 7,
    paddingRight: 8,
  },
  filterChip: {
    minHeight: 30,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  filterChipText: {
    fontFamily: FONTS.sansSemi,
    fontSize: 11.5,
  },
  resultsHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
  },
  resultsTitle: {
    fontFamily: FONTS.heading,
    fontSize: 16,
  },
  resultsCount: {
    fontFamily: FONTS.sansSemi,
    fontSize: 12,
  },
  gridContainer: {
    gap: 10,
  },
  gridRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 10,
  },
  gridCol: {
    flex: 1,
    minWidth: 0,
  },
  skeletonCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 10,
  },
  paginationRow: {
    marginTop: 6,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  pageLabel: {
    fontFamily: FONTS.sansSemi,
    fontSize: 13,
  },
});
