import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AdminDashboardPage } from '@/pages/admin/AdminDashboardPage';

const mockGetDashboardApi = vi.fn();
const mockGetSalesApi = vi.fn();
const mockGetTopProductsApi = vi.fn();

vi.mock('@/api/endpoints/analytics.api', () => ({
  getDashboardApi: (...args: unknown[]) => mockGetDashboardApi(...args),
  getSalesApi: (...args: unknown[]) => mockGetSalesApi(...args),
  getTopProductsApi: (...args: unknown[]) => mockGetTopProductsApi(...args),
}));

vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

describe('AdminDashboardPage (Real Profit & Inventory Analytics)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetDashboardApi.mockResolvedValue({
      period: {
        month: '2026-11',
        from: '2026-11-01T00:00:00.000Z',
        to: '2026-11-30T23:59:59.999Z',
      },
      kpis: {
        totalRevenue: 450000,
        totalCost: 270000,
        netProfit: 180000,
        profitMargin: 40,
        totalUnitsSold: 12,
        totalOrders: 6,
        paidOrdersCount: 5,
        averageOrderValue: 90000,
        totalUsers: 22,
        activeProducts: 7,
        lowStockProducts: 2,
        outOfStockProducts: 1,
        inventoryCostValue: 1200000,
        inventoryRetailValue: 1950000,
      },
      carryOver: {
        previousDeficitDebt: 30000,
        adjustedNetBalance: 150000,
        closingDeficitDebt: 0,
        pendingReceivablesAmount: 85000,
        pendingReceivablesCount: 2,
        inventoryCostValue: 1200000,
        inventoryRetailValue: 1950000,
        carriedInventoryUnits: 38,
      },
      ordersByStatus: {
        DELIVERED: 5,
        PENDING: 1,
      },
      inventoryAlerts: [
        {
          productId: 'p-low',
          name: 'Whisky 12 Años',
          stock: 2,
          lowStockThreshold: 5,
          price: 165000,
          costPrice: 110000,
          available: true,
        },
        {
          productId: 'p-zero',
          name: 'Queso Brie 200g',
          stock: 0,
          lowStockThreshold: 5,
          price: 34000,
          costPrice: 21000,
          available: false,
        },
      ],
    });
    mockGetSalesApi.mockResolvedValue([
      {
        date: '2026-11-18',
        ordersCount: 3,
        unitsSold: 7,
        dailyRevenue: 250000,
        dailyCost: 150000,
        dailyProfit: 100000,
      },
      {
        date: '2026-11-19',
        ordersCount: 2,
        unitsSold: 5,
        dailyRevenue: 200000,
        dailyCost: 120000,
        dailyProfit: 80000,
      },
    ]);
    mockGetTopProductsApi.mockResolvedValue([
      {
        productId: 'p-low',
        name: 'Whisky 12 Años',
        totalQuantitySold: 3,
        totalRevenue: 495000,
        totalCost: 330000,
        totalProfit: 165000,
        profitMargin: 33.3,
        currentStock: 2,
        lowStockThreshold: 5,
        ordersCount: 3,
      },
      {
        productId: 'p-beer',
        name: 'Six Pack Club Colombia',
        totalQuantitySold: 9,
        totalRevenue: 238500,
        totalCost: 157500,
        totalProfit: 81000,
        profitMargin: 34,
        currentStock: 15,
        lowStockThreshold: 5,
        ordersCount: 5,
      },
    ]);
  });

  it('renders real net profit KPIs, product profitability breakdown, and inventory alerts', async () => {
    const user = userEvent.setup();
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter
          future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
        >
          <AdminDashboardPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByText('40% margen')).toBeInTheDocument();
    expect(screen.getByText('Ganancia neta real')).toBeInTheDocument();
    expect(screen.getByText('Costo de compra')).toBeInTheDocument();
    expect(screen.getByText('Capital en inventario')).toBeInTheDocument();
    expect(screen.getByText('12 unidades vendidas (COGS)')).toBeInTheDocument();

    // Sin botón Exportar CSV y sin filtros de 7d/30d/Histórico
    expect(
      screen.queryByRole('button', { name: /exportar csv/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /histórico/i }),
    ).not.toBeInTheDocument();

    // Arrastre de deudas, cobros pendientes e inventario
    expect(screen.getByText('Deuda arrastrada mes ant.')).toBeInTheDocument();
    expect(screen.getByText('2 pedidos pendientes de cobro')).toBeInTheDocument();
    expect(screen.getByText('38 uds')).toBeInTheDocument();

    // Inspector fijo del gráfico (sin tooltip recortado) y cambio de día al hacer clic
    expect(
      await screen.findByText('Detalle del día 2026-11-19'),
    ).toBeInTheDocument();
    await user.click(
      screen.getByRole('button', { name: /ver detalle del 2026-11-18/i }),
    );
    expect(screen.getByText('Detalle del día 2026-11-18')).toBeInTheDocument();

    // Navegación mes a mes
    await user.click(screen.getByRole('button', { name: /mes anterior/i }));
    expect(
      screen.getByRole('button', { name: /mes actual/i }),
    ).toBeInTheDocument();
    expect(mockGetDashboardApi).toHaveBeenCalledTimes(2);

    // Inventory alerts
    expect(screen.getByText('Alertas de inventario')).toBeInTheDocument();
    expect(screen.getByText('Quedan 2 unidades')).toBeInTheDocument();
    expect(screen.getByText('Agotado (0)')).toBeInTheDocument();

    // Product profitability table & sort toggle
    expect(await screen.findByText('33.3%')).toBeInTheDocument();
    expect(screen.getByText('Rentabilidad real por producto')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /más vendidos/i }));
    expect(screen.getByText('Six Pack Club Colombia')).toBeInTheDocument();
  });

  it('renders mobile product profitability cards instead of wide table on viewports < 768px', async () => {
    const originalMatchMedia = window.matchMedia;
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      configurable: true,
      value: vi.fn().mockReturnValue({
        matches: true,
        media: '(max-width: 767px)',
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
      }),
    });

    try {
      const queryClient = new QueryClient({
        defaultOptions: { queries: { retry: false } },
      });

      render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter
            future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
          >
            <AdminDashboardPage />
          </MemoryRouter>
        </QueryClientProvider>,
      );

      expect(await screen.findByText('33.3%')).toBeInTheDocument();
      expect(screen.queryByRole('table')).not.toBeInTheDocument();
      expect(screen.getAllByRole('article')).toHaveLength(2);
    } finally {
      window.matchMedia = originalMatchMedia;
    }
  });
});
