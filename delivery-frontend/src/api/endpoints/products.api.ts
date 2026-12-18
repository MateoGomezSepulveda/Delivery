import { apiClient } from '@/api/axios.client';
import { createCategoryApi, getCategoriesApi } from '@/api/endpoints/categories.api';
import type { PaginatedResponse } from '@/types/api.types';
import type {
  CreateProductPayload,
  Product,
  ProductQueryParams,
} from '@/types/catalog.types';

const RECENT_UPDATES_TTL_MS = 10 * 60 * 1000; // 10 min (sincronizado con TTL de Redis en backend)
const recentProductUpdates = new Map<
  string,
  { product: Product; timestamp: number }
>();
const recentProductDeletes = new Map<string, number>();

export function clearRecentProductMutations(): void {
  recentProductUpdates.clear();
  recentProductDeletes.clear();
}

function applyRecentMutations(products: Product[]): Product[] {
  const now = Date.now();
  return products
    .filter((p) => {
      const deletedAt = recentProductDeletes.get(p._id);
      if (deletedAt && now - deletedAt < RECENT_UPDATES_TTL_MS) {
        return false;
      }
      return true;
    })
    .map((p) => {
      const entry = recentProductUpdates.get(p._id);
      if (entry && now - entry.timestamp < RECENT_UPDATES_TTL_MS) {
        return {
          ...p,
          ...entry.product,
          categoryId:
            typeof p.categoryId === 'object' &&
            p.categoryId !== null &&
            typeof entry.product.categoryId === 'string' &&
            p.categoryId._id === entry.product.categoryId
              ? p.categoryId
              : entry.product.categoryId,
        };
      }
      return p;
    });
}

export async function getProductsApi(
  params?: ProductQueryParams,
): Promise<PaginatedResponse<Product>> {
  const cleanParams: Record<string, unknown> = {};
  if (params) {
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined && value !== '' && value !== null) {
        cleanParams[key] = value;
      }
    });
  }

  const response = await apiClient.get<PaginatedResponse<Product> | Product[]>(
    '/products',
    {
      params: cleanParams,
    },
  );

  if (Array.isArray(response.data)) {
    const merged = applyRecentMutations(response.data);
    return {
      data: merged,
      meta: {
        total: merged.length,
        page: 1,
        lastPage: 1,
      },
    };
  }

  return {
    ...response.data,
    data: applyRecentMutations(response.data.data ?? []),
  };
}

export async function getProductByIdApi(id: string): Promise<Product> {
  const response = await apiClient.get<Product>(`/products/${id}`);
  const entry = recentProductUpdates.get(id);
  if (entry && Date.now() - entry.timestamp < RECENT_UPDATES_TTL_MS) {
    return { ...response.data, ...entry.product };
  }
  return response.data;
}

export async function createProductApi(
  payload: CreateProductPayload,
): Promise<Product> {
  const response = await apiClient.post<Product>('/products', payload);
  if (response.data?._id) {
    recentProductUpdates.set(response.data._id, {
      product: response.data,
      timestamp: Date.now(),
    });
  }
  return response.data;
}

export async function updateProductApi(
  id: string,
  payload: Partial<CreateProductPayload>,
): Promise<Product> {
  const response = await apiClient.patch<Product>(`/products/${id}`, payload);
  recentProductUpdates.set(id, {
    product: response.data,
    timestamp: Date.now(),
  });
  return response.data;
}

export async function deleteProductApi(id: string): Promise<void> {
  await apiClient.delete(`/products/${id}`);
  recentProductUpdates.delete(id);
  recentProductDeletes.set(id, Date.now());
}

/**
 * Semilla rápida de catálogo de quesos y charcutería (requiere sesión ADMIN)
 */
export async function seedDemoCatalogApi(): Promise<void> {
  const demoCategories = [
    {
      name: 'Quesos Frescos',
      description: 'Queso doble crema, campesino, mozzarella y cuajada fresca con cadena de frío',
    },
    {
      name: 'Quesos Madurados',
      description: 'Manchego, gouda, brie, parmesano y quesos importados de maduración selecta',
    },
    {
      name: 'Charcutería y Embutidos',
      description: 'Jamón serrano, salami genovés, chorizo español, prosciutto y carnes frías',
    },
    {
      name: 'Tablas y Acompañamientos',
      description: 'Tablas listas para compartir, frutos secos, aceitunas y mermeladas artesanales',
    },
  ];

  const existingCats = await getCategoriesApi({ limit: 50 });
  const categoryMap = new Map<string, string>();
  existingCats.data.forEach((c) => categoryMap.set(c.name, c._id));

  for (const cat of demoCategories) {
    if (!categoryMap.has(cat.name)) {
      const created = await createCategoryApi(cat);
      categoryMap.set(cat.name, created._id);
    }
  }

  const freshCheesesId = categoryMap.get('Quesos Frescos')!;
  const agedCheesesId = categoryMap.get('Quesos Madurados')!;
  const charcuterieId = categoryMap.get('Charcutería y Embutidos')!;
  const boardsId = categoryMap.get('Tablas y Acompañamientos')!;

  const demoProducts: CreateProductPayload[] = [
    {
      name: 'Queso Doble Crema Artesanal 500g',
      description:
        'Queso fresco hilado de textura suave y sabor lácteo equilibrado, ideal para cocina, restaurantes y desayunos.',
      price: 16500,
      costPrice: 11000,
      stock: 25,
      lowStockThreshold: 5,
      available: true,
      categoryId: freshCheesesId,
      image:
        'https://images.unsplash.com/photo-1486297678162-eb2a19b0a32d?auto=format&fit=crop&w=900&q=80',
    },
    {
      name: 'Queso Mozzarella Bloque Para Pizzería 1kg',
      description:
        'Queso mozzarella de fundido uniforme y elástico, presentación institucional y para hogar.',
      price: 32000,
      costPrice: 22500,
      stock: 18,
      lowStockThreshold: 5,
      available: true,
      categoryId: freshCheesesId,
      image:
        'https://images.unsplash.com/photo-1452195100486-9cc805987862?auto=format&fit=crop&w=900&q=80',
    },
    {
      name: 'Queso Brie Francés Cremoso 200g',
      description:
        'Queso madurado de pasta blanda y corteza blanca, perfecto para tablas gourmet y entradas.',
      price: 34000,
      costPrice: 21500,
      stock: 10,
      lowStockThreshold: 5,
      available: true,
      categoryId: agedCheesesId,
      image:
        'https://images.unsplash.com/photo-1486297678162-eb2a19b0a32d?auto=format&fit=crop&w=900&q=80',
    },
    {
      name: 'Queso Gouda Holandés Madurado 250g',
      description:
        'Queso semiduro de notas mantequillosas y ligeramente dulces, empacado al vacío.',
      price: 26500,
      costPrice: 17500,
      stock: 14,
      lowStockThreshold: 5,
      available: true,
      categoryId: agedCheesesId,
      image:
        'https://images.unsplash.com/photo-1452195100486-9cc805987862?auto=format&fit=crop&w=900&q=80',
    },
    {
      name: 'Jamón Serrano Curado Tajado 150g',
      description:
        'Lonchas finas de jamón curado tradicional, listas para tablas de charcutería y platos fríos.',
      price: 28900,
      costPrice: 18500,
      stock: 12,
      lowStockThreshold: 5,
      available: true,
      categoryId: charcuterieId,
      image:
        'https://images.unsplash.com/photo-1452195100486-9cc805987862?auto=format&fit=crop&w=900&q=80',
    },
    {
      name: 'Salami Artesanal Especiado 200g',
      description:
        'Embutido curado con especias seleccionadas, corte fino empacado al vacío.',
      price: 21500,
      costPrice: 13800,
      stock: 16,
      lowStockThreshold: 5,
      available: true,
      categoryId: charcuterieId,
      image:
        'https://images.unsplash.com/photo-1486297678162-eb2a19b0a32d?auto=format&fit=crop&w=900&q=80',
    },
    {
      name: 'Tabla de Queso Manchego, Gouda & Jamón Serrano (350g)',
      description:
        'Selección lista para consumir con queso manchego curado, gouda holandés, jamón serrano y aceitunas.',
      price: 48900,
      costPrice: 29000,
      stock: 8,
      lowStockThreshold: 3,
      available: true,
      categoryId: boardsId,
      image:
        'https://images.unsplash.com/photo-1452195100486-9cc805987862?auto=format&fit=crop&w=900&q=80',
    },
    {
      name: 'Mix Premium Almendras, Marañones y Pistachos 250g',
      description:
        'Mezcla tostada con toque de sal marina, el acompañante ideal para tus tablas de quesos y charcutería.',
      price: 22900,
      costPrice: 13800,
      stock: 15,
      lowStockThreshold: 5,
      available: true,
      categoryId: boardsId,
      image:
        'https://images.unsplash.com/photo-1599599810769-bcde5a160d32?auto=format&fit=crop&w=900&q=80',
    },
  ];

  for (const prod of demoProducts) {
    await createProductApi(prod);
  }

  // Crear también un cupón promocional de prueba (BIENVENIDA20)
  try {
    await apiClient.post('/coupons', {
      code: 'BIENVENIDA20',
      discountType: 'PERCENTAGE',
      discountValue: 20,
      minOrderAmount: 15000,
      maxDiscountAmount: 25000,
      expirationDate: '2027-12-31T23:59:59.000Z',
      usageLimit: 100,
      isActive: true,
    });
  } catch {
    // Si el cupón BIENVENIDA20 ya existe en MongoDB, continuamos sin error
  }
}
