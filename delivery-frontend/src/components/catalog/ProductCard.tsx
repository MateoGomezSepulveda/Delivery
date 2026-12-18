import {
  AlertTriangle,
  Eye,
  Plus,
  ShoppingBag,
  UtensilsCrossed,
} from 'lucide-react';
import type { Category, Product } from '@/types/catalog.types';
import { formatCurrency } from '@/utils/formatters';
import { getProductStockState } from '@/utils/inventory';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';

interface ProductCardProps {
  product: Product;
  categoryName?: string;
  onSelectProduct: (product: Product) => void;
  onAddToCart?: (product: Product) => void;
}

const FALLBACK_PRODUCT_IMAGE =
  'https://images.unsplash.com/photo-1452195100486-9cc805987862?auto=format&fit=crop&w=900&q=80';

export function ProductCard({
  product,
  categoryName,
  onSelectProduct,
  onAddToCart,
}: ProductCardProps) {
  const resolvedCategoryName =
    categoryName ||
    (typeof product.categoryId === 'object' && product.categoryId !== null
      ? (product.categoryId as Category).name
      : 'Especialidad');
  const stockState = getProductStockState(product);

  return (
    <article
      onClick={() => onSelectProduct(product)}
      className="group rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-card hover:border-orange-300 dark:hover:border-orange-700/80 transition-colors duration-200 flex flex-col cursor-pointer"
    >
      {/* Fixed aspect ratio image container (Zero CLS per ui-ux-pro-max) */}
      <div className="relative aspect-[4/3] w-full overflow-hidden bg-slate-100 dark:bg-slate-800">
        {product.image ? (
          <img
            src={product.image}
            alt={product.name}
            loading="lazy"
            onError={(e) => {
              (e.currentTarget as HTMLImageElement).src = FALLBACK_PRODUCT_IMAGE;
            }}
            className={`h-full w-full object-cover transition-opacity duration-200 group-hover:opacity-95 ${
              stockState.isOutOfStock ? 'grayscale opacity-70' : ''
            }`}
          />
        ) : (
          <div className="h-full w-full flex flex-col items-center justify-center text-slate-400 gap-2">
            <UtensilsCrossed className="w-8 h-8 text-orange-500/70" />
            <span className="text-xs font-medium">Quesos &amp; Charcutería</span>
          </div>
        )}

        {/* Top Badges */}
        <div className="absolute top-2 left-2 right-2 sm:top-3 sm:left-3 sm:right-3 flex items-start justify-between gap-1.5 sm:gap-2">
          <span className="max-w-[60%] sm:max-w-none truncate rounded-full bg-slate-950/75 backdrop-blur-md text-white px-2 py-0.5 sm:px-3 sm:py-1 text-[10px] sm:text-[11px] font-semibold">
            {resolvedCategoryName}
          </span>
          {stockState.isOutOfStock ? (
            <Badge
              variant="danger"
              className="shrink-0 px-1.5 py-0.5 text-[10px] sm:px-2.5 sm:text-xs"
            >
              Agotado
            </Badge>
          ) : stockState.isLowStock ? (
            <Badge
              variant="warning"
              className="shrink-0 px-1.5 py-0.5 text-[10px] sm:px-2.5 sm:text-xs"
            >
              Quedan {stockState.stock} {stockState.stock === 1 ? 'ud' : 'uds'}
            </Badge>
          ) : (
            <Badge variant="success" className="hidden sm:inline-flex shrink-0">
              Disponible
            </Badge>
          )}
        </div>
      </div>

      {/* Card Body */}
      <div className="p-2.5 sm:p-4 lg:p-5 flex-1 flex flex-col justify-between gap-2.5 sm:gap-4">
        <div className="space-y-1 sm:space-y-1.5">
          <h3 className="font-heading text-[13px] sm:text-base lg:text-lg font-bold text-slate-900 dark:text-white group-hover:text-orange-600 dark:group-hover:text-orange-400 transition-colors line-clamp-2 sm:line-clamp-1 leading-snug">
            {product.name}
          </h3>
          <p className="hidden sm:line-clamp-2 text-xs sm:text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
            {product.description}
          </p>
          {stockState.lowStockLabel && (
            <p
              role="status"
              className="inline-flex items-center gap-1 sm:gap-1.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200/80 dark:border-amber-800/60 px-2 py-0.5 sm:px-2.5 sm:py-1 text-[10px] sm:text-xs font-bold text-amber-800 dark:text-amber-300 mt-1"
            >
              <AlertTriangle className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
              <span className="line-clamp-1">{stockState.lowStockLabel}</span>
            </p>
          )}
        </div>

        <div className="pt-2 border-t border-slate-100 dark:border-slate-800/80 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div className="min-w-0">
            <span className="hidden sm:block text-[10px] uppercase tracking-wider font-semibold text-slate-400">
              Precio
            </span>
            <span className="font-heading text-sm sm:text-lg font-extrabold text-slate-900 dark:text-white tabular-nums block truncate">
              {formatCurrency(product.price)}
            </span>
          </div>

          <div
            className="flex items-center gap-1.5 sm:gap-2 w-full sm:w-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <Button
              variant="outline"
              size="icon"
              onClick={() => onSelectProduct(product)}
              title="Ver detalles y opiniones del producto"
              className="hidden sm:inline-flex shrink-0"
            >
              <Eye className="w-4 h-4" />
            </Button>

            <Button
              variant="primary"
              size="sm"
              disabled={stockState.isOutOfStock}
              onClick={() =>
                onAddToCart ? onAddToCart(product) : onSelectProduct(product)
              }
              className="w-full sm:w-auto px-2.5 sm:px-3 text-xs sm:text-sm"
              leftIcon={
                !stockState.isOutOfStock ? (
                  <Plus className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                ) : (
                  <ShoppingBag className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                )
              }
            >
              {!stockState.isOutOfStock ? 'Agregar' : 'Agotado'}
            </Button>
          </div>
        </div>
      </div>
    </article>
  );
}
