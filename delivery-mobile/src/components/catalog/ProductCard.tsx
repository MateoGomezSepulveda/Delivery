import { LinearGradient } from 'expo-linear-gradient';
import {
  AlertTriangle,
  CheckCircle2,
  Plus,
  Tag,
  XCircle,
} from 'lucide-react-native';
import React, { useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { FONTS, useAppTheme } from '@/theme/colors';
import type { Category, Product } from '@/types/catalog.types';
import { formatCurrency } from '@/utils/formatters';
import { getProductStockState } from '@/utils/inventory';

const FALLBACK_IMAGE =
  'https://images.unsplash.com/photo-1514362545857-3bc16c4c7d1b?auto=format&fit=crop&w=800&q=80';

export interface ProductCardProps {
  product: Product;
  categoryName?: string;
  isAdding?: boolean;
  onAddToCart: (product: Product) => void;
  onViewDetail: (product: Product) => void;
}

export function resolveCategoryName(
  categoryId: Product['categoryId'],
  fallbackName?: string,
): string {
  if (fallbackName) return fallbackName;
  if (categoryId && typeof categoryId === 'object' && 'name' in categoryId) {
    return (categoryId as Category).name;
  }
  return 'Catálogo';
}

export function ProductCard({
  product,
  categoryName,
  isAdding = false,
  onAddToCart,
  onViewDetail,
}: ProductCardProps) {
  const colors = useAppTheme();
  const [imgError, setImgError] = useState(false);

  const stockState = getProductStockState(product);
  const catLabel = resolveCategoryName(product.categoryId, categoryName);
  const imageUri =
    !imgError && product.image?.trim() ? product.image.trim() : FALLBACK_IMAGE;

  const isOut = stockState.isOutOfStock;

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: isOut ? colors.surfaceMuted : colors.surface,
          borderColor: colors.border,
        },
      ]}
    >
      {/* Área superior clicable para ver el detalle (evita anidar <button> dentro de <button> en Web) */}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Ver detalle de ${product.name}`}
        onPress={() => onViewDetail(product)}
        style={({ pressed }) => [
          styles.previewPressable,
          { opacity: pressed ? 0.92 : 1 },
        ]}
      >
        {/* Imagen cuadrada compacta con Categoría arriba y Disponibilidad abajo */}
        <View
          style={[styles.imageWrap, { backgroundColor: colors.surfaceMuted }]}
        >
          <Image
            source={{ uri: imageUri }}
            onError={() => setImgError(true)}
            resizeMode="cover"
            style={[
              styles.image,
              isOut && styles.imageOutOfStock,
              isOut &&
                (Platform.OS === 'web'
                  ? ({ filter: 'grayscale(100%)' } as object)
                  : { filter: [{ grayscale: 1 }] }),
            ]}
          />

          {isOut ? (
            <View pointerEvents="none" style={styles.outOfStockScrim} />
          ) : null}

          {/* Viñeta sutil inferior para que el badge translúcido contraste sin tapar el producto */}
          <LinearGradient
            pointerEvents="none"
            colors={['rgba(15, 23, 42, 0)', 'rgba(15, 23, 42, 0.26)']}
            start={{ x: 0.5, y: 0 }}
            end={{ x: 0.5, y: 1 }}
            style={styles.bottomGradient}
          />

          {/* Arriba-izquierda: Píldora de Categoría translúcida */}
          <View style={styles.topOverlayRow}>
            <View
              style={[
                styles.categoryPill,
                Platform.OS === 'web' &&
                  ({ backdropFilter: 'blur(6px)' } as object),
                isOut && { backgroundColor: 'rgba(226, 232, 240, 0.76)' },
              ]}
            >
              <Tag
                size={10}
                color={isOut ? '#475569' : '#EA580C'}
                strokeWidth={2.3}
              />
              <Text
                numberOfLines={1}
                style={[
                  styles.categoryPillText,
                  isOut && { color: '#334155' },
                ]}
              >
                {catLabel}
              </Text>
            </View>
          </View>

          {/* Abajo-derecha (diagonal opuesta): Píldora de Disponibilidad translúcida */}
          <View style={styles.bottomOverlayRow}>
            {isOut ? (
              <View
                style={[
                  styles.stockPill,
                  Platform.OS === 'web' &&
                    ({ backdropFilter: 'blur(6px)' } as object),
                  {
                    backgroundColor: 'rgba(220, 38, 38, 0.88)',
                    borderColor: 'rgba(254, 202, 202, 0.48)',
                  },
                ]}
              >
                <XCircle size={10} color="#FFFFFF" strokeWidth={2.4} />
                <Text style={styles.stockPillText}>Agotado</Text>
              </View>
            ) : stockState.isLowStock ? (
              <View
                style={[
                  styles.stockPill,
                  Platform.OS === 'web' &&
                    ({ backdropFilter: 'blur(6px)' } as object),
                  { backgroundColor: 'rgba(217, 119, 6, 0.76)' },
                ]}
              >
                <AlertTriangle size={10} color="#FFFFFF" strokeWidth={2.3} />
                <Text style={styles.stockPillText}>
                  Quedan {stockState.stock} uds
                </Text>
              </View>
            ) : (
              <View
                style={[
                  styles.stockPill,
                  Platform.OS === 'web' &&
                    ({ backdropFilter: 'blur(6px)' } as object),
                  { backgroundColor: 'rgba(5, 150, 105, 0.72)' },
                ]}
              >
                <CheckCircle2 size={10} color="#FFFFFF" strokeWidth={2.3} />
                <Text style={styles.stockPillText}>Disponible</Text>
              </View>
            )}
          </View>
        </View>

        {/* Información del producto */}
        <View style={styles.bodyTop}>
          <Text
            numberOfLines={2}
            style={[
              styles.productTitle,
              { color: isOut ? colors.textMuted : colors.text },
            ]}
          >
            {product.name}
          </Text>

          <Text
            numberOfLines={1}
            style={[
              styles.priceValue,
              { color: isOut ? colors.textMuted : colors.text },
            ]}
          >
            {formatCurrency(product.price)}
          </Text>
        </View>
      </Pressable>

      {/* Botón CTA independiente (hermano del Pressable superior) */}
      <View style={styles.ctaWrap}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={
            isOut
              ? `${product.name} agotado`
              : `Agregar ${product.name} al carrito`
          }
          disabled={isOut || isAdding}
          onPress={() => onAddToCart(product)}
          style={({ pressed }) => [
            styles.addBtn,
            isOut
              ? {
                  backgroundColor: colors.dangerSoft,
                  borderColor: colors.dangerBorder,
                  borderWidth: 1,
                }
              : {
                  backgroundColor: colors.primary,
                  opacity: pressed || isAdding ? 0.86 : 1,
                },
          ]}
        >
          {isAdding ? (
            <ActivityIndicator size="small" color="#FFFFFF" />
          ) : isOut ? (
            <>
              <XCircle size={13} color={colors.danger} strokeWidth={2.3} />
              <Text style={[styles.addBtnText, { color: colors.danger }]}>
                Agotado
              </Text>
            </>
          ) : (
            <>
              <Plus size={14} color="#FFFFFF" strokeWidth={2.5} />
              <Text style={[styles.addBtnText, { color: '#FFFFFF' }]}>
                Agregar
              </Text>
            </>
          )}
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flex: 1,
    borderRadius: 16,
    borderWidth: 1,
    overflow: 'hidden',
    shadowColor: '#0F172A',
    shadowOpacity: 0.05,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  previewPressable: {
    flex: 1,
  },
  imageWrap: {
    width: '100%',
    aspectRatio: 1.08,
    position: 'relative',
  },
  image: {
    width: '100%',
    height: '100%',
  },
  imageOutOfStock: {
    opacity: 0.65,
  },
  outOfStockScrim: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(100, 116, 139, 0.36)',
  },
  bottomGradient: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 40,
  },
  topOverlayRow: {
    position: 'absolute',
    top: 7,
    left: 7,
    right: 7,
    flexDirection: 'row',
    alignItems: 'center',
  },
  categoryPill: {
    maxWidth: '92%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(255, 255, 255, 0.78)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.45)',
    paddingHorizontal: 8,
    paddingVertical: 3.5,
    borderRadius: 999,
    shadowColor: '#0F172A',
    shadowOpacity: 0.1,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 1 },
    elevation: 2,
  },
  categoryPillText: {
    fontFamily: FONTS.sansBold,
    fontSize: 10,
    color: '#0F172A',
  },
  bottomOverlayRow: {
    position: 'absolute',
    bottom: 7,
    left: 7,
    right: 7,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  stockPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3.5,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.28)',
    paddingHorizontal: 8,
    paddingVertical: 3.5,
    borderRadius: 999,
  },
  stockPillText: {
    fontFamily: FONTS.sansBold,
    fontSize: 9.5,
    color: '#FFFFFF',
  },
  bodyTop: {
    flex: 1,
    paddingHorizontal: 10,
    paddingTop: 9,
    paddingBottom: 7,
    justifyContent: 'space-between',
    gap: 6,
  },
  productTitle: {
    fontFamily: FONTS.heading,
    fontSize: 13.5,
    lineHeight: 17.5,
  },
  priceValue: {
    fontFamily: FONTS.heading,
    fontSize: 15.5,
  },
  ctaWrap: {
    paddingHorizontal: 10,
    paddingBottom: 10,
  },
  addBtn: {
    minHeight: 35,
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingHorizontal: 10,
  },
  addBtnText: {
    fontFamily: FONTS.sansBold,
    fontSize: 12.5,
  },
});
