jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => undefined),
  removeItem: jest.fn(async () => undefined),
}));

import { hydrateCartProducts } from '@/hooks/useCartMutations';
import type { Product } from '@/types/catalog.types';
import type { Cart } from '@/types/order.types';

describe('hydrateCartProducts (cart image/name hydration on add)', () => {
  const quesoProduct: Product = {
    _id: 'prod-queso-1',
    name: 'Queso ortiz',
    description: 'Bloque doble crema',
    price: 55000,
    image: 'data:image/jpeg;base64,QUESO_IMAGE',
    available: true,
    stock: 16,
    categoryId: 'cat-1',
  };

  const vinoProduct: Product = {
    _id: 'prod-vino-2',
    name: 'Vino Reserva',
    description: 'Cabernet Sauvignon',
    price: 78000,
    image: 'https://cdn.example.com/vino.jpg',
    available: true,
    stock: 8,
    categoryId: 'cat-2',
  };

  it('replaces unpopulated string productId with the added product immediately', () => {
    const rawServerCart: Cart = {
      _id: 'cart-1',
      userId: 'user-1',
      status: 'ACTIVE',
      total: 55000,
      items: [
        {
          productId: 'prod-queso-1',
          quantity: 1,
          price: 55000,
        },
      ],
    };

    const hydrated = hydrateCartProducts(rawServerCart, undefined, quesoProduct);
    const itemProd = hydrated.items[0].productId as Product;

    expect(typeof itemProd).toBe('object');
    expect(itemProd.name).toBe('Queso ortiz');
    expect(itemProd.image).toBe('data:image/jpeg;base64,QUESO_IMAGE');
    expect(itemProd.stock).toBe(16);
  });

  it('preserves previously populated items when a new product is added', () => {
    const previousCart: Cart = {
      _id: 'cart-1',
      userId: 'user-1',
      status: 'ACTIVE',
      total: 78000,
      items: [
        {
          productId: vinoProduct,
          quantity: 1,
          price: 78000,
        },
      ],
    };

    const rawServerCart: Cart = {
      _id: 'cart-1',
      userId: 'user-1',
      status: 'ACTIVE',
      total: 133000,
      items: [
        { productId: 'prod-vino-2', quantity: 1, price: 78000 },
        { productId: 'prod-queso-1', quantity: 1, price: 55000 },
      ],
    };

    const hydrated = hydrateCartProducts(
      rawServerCart,
      previousCart,
      quesoProduct,
    );

    expect((hydrated.items[0].productId as Product).image).toBe(
      'https://cdn.example.com/vino.jpg',
    );
    expect((hydrated.items[1].productId as Product).image).toBe(
      'data:image/jpeg;base64,QUESO_IMAGE',
    );
  });
});
