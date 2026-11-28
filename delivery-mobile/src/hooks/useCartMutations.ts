import { useMutation, useQueryClient } from '@tanstack/react-query';
import { extractErrorMessage } from '@/api/axios.client';
import {
  addToCartApi,
  clearCartApi,
  removeFromCartApi,
  updateCartItemQuantityApi,
} from '@/api/endpoints/cart.api';
import { toast } from '@/store/useToastStore';
import type { Product } from '@/types/catalog.types';
import type { Cart, CartItem } from '@/types/order.types';

function getItemProductId(item: CartItem): string {
  return typeof item.productId === 'object' && item.productId !== null
    ? item.productId._id
    : String(item.productId);
}

function calculateCartTotal(items: CartItem[]): number {
  return items.reduce((sum, item) => sum + item.price * item.quantity, 0);
}

/**
 * Garantiza que ningún ítem del carrito pierda la información del producto (imagen, nombre, stock)
 * si el backend devuelve un `productId` sin poblar (string) tras una mutación.
 */
export function hydrateCartProducts(
  cart: Cart,
  previousCart?: Cart,
  addedProduct?: Product,
): Cart {
  const knownProducts = new Map<string, Product>();

  if (previousCart?.items) {
    for (const item of previousCart.items) {
      if (typeof item.productId === 'object' && item.productId !== null) {
        knownProducts.set(item.productId._id, item.productId);
      }
    }
  }

  if (addedProduct?._id) {
    knownProducts.set(addedProduct._id, addedProduct);
  }

  if (knownProducts.size === 0 || !Array.isArray(cart.items)) {
    return cart;
  }

  let changed = false;
  const hydratedItems = cart.items.map((item) => {
    if (typeof item.productId === 'object' && item.productId !== null) {
      return item;
    }
    const id = String(item.productId);
    const known = knownProducts.get(id);
    if (!known) return item;
    changed = true;
    return {
      ...item,
      productId: known,
    };
  });

  return changed ? { ...cart, items: hydratedItems } : cart;
}

export function useCartMutations(options?: {
  onAddSuccess?: (
    cart: Cart,
    variables: { productId: string; quantity: number; product?: Product },
  ) => void;
}) {
  const queryClient = useQueryClient();

  const addMutation = useMutation({
    mutationFn: ({
      productId,
      quantity = 1,
    }: {
      productId: string;
      quantity?: number;
      product?: Product;
    }) => addToCartApi(productId, quantity),
    onMutate: async ({ productId, quantity = 1, product }) => {
      await queryClient.cancelQueries({ queryKey: ['cart'] });
      const previousCart = queryClient.getQueryData<Cart>(['cart']);

      queryClient.setQueryData<Cart | undefined>(['cart'], (current) => {
        if (!current) {
          if (!product) return current;
          const items: CartItem[] = [
            { productId: product, quantity, price: product.price },
          ];
          return {
            _id: 'optimistic-cart',
            userId: '',
            status: 'ACTIVE',
            items,
            total: calculateCartTotal(items),
          };
        }

        const existingIndex = current.items.findIndex(
          (item) => getItemProductId(item) === productId,
        );

        let nextItems: CartItem[];
        if (existingIndex >= 0) {
          nextItems = current.items.map((item, idx) =>
            idx === existingIndex
              ? {
                  ...item,
                  productId:
                    typeof item.productId === 'object' && item.productId !== null
                      ? item.productId
                      : (product ?? item.productId),
                  quantity: item.quantity + quantity,
                }
              : item,
          );
        } else if (product) {
          nextItems = [
            ...current.items,
            { productId: product, quantity, price: product.price },
          ];
        } else {
          return current;
        }

        return {
          ...current,
          items: nextItems,
          total: calculateCartTotal(nextItems),
        };
      });

      return { previousCart };
    },
    onSuccess: (updatedCart, variables, context) => {
      const hydrated = hydrateCartProducts(
        updatedCart,
        context?.previousCart,
        variables.product,
      );
      queryClient.setQueryData(['cart'], hydrated);
      options?.onAddSuccess?.(hydrated, {
        productId: variables.productId,
        quantity: variables.quantity ?? 1,
        product: variables.product,
      });
    },
    onError: (err, _vars, context) => {
      if (context && 'previousCart' in context) {
        queryClient.setQueryData(['cart'], context.previousCart);
      }
      toast.error('No se pudo agregar al carrito', {
        description: extractErrorMessage(err),
      });
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ['cart'] });
    },
  });

  const updateQuantityMutation = useMutation({
    mutationFn: ({
      productId,
      quantity,
    }: {
      productId: string;
      quantity: number;
    }) => updateCartItemQuantityApi(productId, quantity),
    onMutate: async ({ productId, quantity }) => {
      await queryClient.cancelQueries({ queryKey: ['cart'] });
      const previousCart = queryClient.getQueryData<Cart>(['cart']);
      if (previousCart) {
        const nextItems =
          quantity <= 0
            ? previousCart.items.filter(
                (item) => getItemProductId(item) !== productId,
              )
            : previousCart.items.map((item) =>
                getItemProductId(item) === productId
                  ? { ...item, quantity }
                  : item,
              );

        queryClient.setQueryData<Cart>(['cart'], {
          ...previousCart,
          items: nextItems,
          total: calculateCartTotal(nextItems),
        });
      }
      return { previousCart };
    },
    onError: (err, _vars, context) => {
      if (context?.previousCart) {
        queryClient.setQueryData(['cart'], context.previousCart);
      }
      toast.error('No se pudo actualizar la cantidad', {
        description: extractErrorMessage(err),
      });
    },
    onSuccess: (updatedCart, _vars, context) => {
      const hydrated = hydrateCartProducts(updatedCart, context?.previousCart);
      queryClient.setQueryData(['cart'], hydrated);
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ['cart'] });
    },
  });

  const removeMutation = useMutation({
    mutationFn: (productId: string) => removeFromCartApi(productId),
    onMutate: async (productId) => {
      await queryClient.cancelQueries({ queryKey: ['cart'] });
      const previousCart = queryClient.getQueryData<Cart>(['cart']);
      if (previousCart) {
        const nextItems = previousCart.items.filter(
          (item) => getItemProductId(item) !== productId,
        );
        queryClient.setQueryData<Cart>(['cart'], {
          ...previousCart,
          items: nextItems,
          total: calculateCartTotal(nextItems),
        });
      }
      return { previousCart };
    },
    onSuccess: (updatedCart, _vars, context) => {
      const hydrated = hydrateCartProducts(updatedCart, context?.previousCart);
      queryClient.setQueryData(['cart'], hydrated);
      toast.info('Producto eliminado del carrito');
    },
    onError: (err, _vars, context) => {
      if (context?.previousCart) {
        queryClient.setQueryData(['cart'], context.previousCart);
      }
      toast.error('No se pudo eliminar el producto', {
        description: extractErrorMessage(err),
      });
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ['cart'] });
    },
  });

  const clearMutation = useMutation({
    mutationFn: () => clearCartApi(),
    onSuccess: (updatedCart) => {
      queryClient.setQueryData(['cart'], updatedCart);
      toast.info('Carrito vaciado');
    },
    onError: (err) => {
      toast.error('No se pudo vaciar el carrito', {
        description: extractErrorMessage(err),
      });
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ['cart'] });
    },
  });

  return {
    addMutation,
    updateQuantityMutation,
    removeMutation,
    clearMutation,
  };
}
