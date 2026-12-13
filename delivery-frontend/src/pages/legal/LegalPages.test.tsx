import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { PrivacyPolicyPage } from '@/pages/legal/PrivacyPolicyPage';
import { DeleteAccountPage } from '@/pages/legal/DeleteAccountPage';
import { useAuthStore } from '@/store/useAuthStore';

const mockDeleteMyAccountApi = vi.fn();
const mockToastSuccess = vi.fn();
const mockToastError = vi.fn();

vi.mock('@/api/endpoints/users.api', () => ({
  deleteMyAccountApi: (...args: unknown[]) => mockDeleteMyAccountApi(...args),
}));

vi.mock('sonner', () => ({
  toast: {
    success: (...args: unknown[]) => mockToastSuccess(...args),
    error: (...args: unknown[]) => mockToastError(...args),
  },
}));

function renderWithProviders(ui: React.ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter
        future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
      >
        {ui}
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Legal Pages (/privacy y /delete-account)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuthStore.setState({
      user: null,
      accessToken: null,
      refreshToken: null,
      isAuthenticated: false,
      isHydrating: false,
    });
  });

  it('renders PrivacyPolicyPage with sections and link to /delete-account', () => {
    renderWithProviders(<PrivacyPolicyPage />);
    expect(
      screen.getByRole('heading', { name: /política de privacidad/i }),
    ).toBeInTheDocument();
    expect(screen.getByText(/deliveryproo\.com/i)).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: /eliminar mi cuenta/i }),
    ).toHaveAttribute('href', '/delete-account');
  });

  it('prompts unauthenticated visitors on DeleteAccountPage to sign in first', () => {
    renderWithProviders(<DeleteAccountPage />);
    expect(
      screen.getByRole('button', {
        name: /iniciar sesión para eliminar mi cuenta/i,
      }),
    ).toBeInTheDocument();
  });

  it('requires typing ELIMINAR and calls deleteMyAccountApi when authenticated', async () => {
    const user = userEvent.setup();
    mockDeleteMyAccountApi.mockResolvedValue({
      deleted: true,
      message: 'Cuenta eliminada',
    });

    useAuthStore.setState({
      user: {
        _id: 'user-1',
        name: 'Cliente Demo',
        email: 'cliente@deliveryproo.com',
        role: 'CLIENT',
        authProviders: ['local'],
      },
      accessToken: 'token-123',
      refreshToken: 'refresh-123',
      isAuthenticated: true,
      isHydrating: false,
      logout: vi.fn().mockResolvedValue(undefined),
    });

    renderWithProviders(<DeleteAccountPage />);

    const deleteBtn = screen.getByRole('button', {
      name: /eliminar mi cuenta permanentemente/i,
    });
    expect(deleteBtn).toBeDisabled();

    await user.type(
      screen.getByLabelText(/escribe "eliminar" para confirmar/i),
      'ELIMINAR',
    );
    await user.type(screen.getByLabelText(/motivo/i), 'Prueba de cierre');
    expect(deleteBtn).toBeEnabled();

    await user.click(deleteBtn);

    await waitFor(() => {
      expect(mockDeleteMyAccountApi).toHaveBeenCalledWith({
        password: undefined,
        reason: 'Prueba de cierre',
      });
      expect(
        screen.getByText(/cuenta eliminada definitivamente/i),
      ).toBeInTheDocument();
    });
  });
});
