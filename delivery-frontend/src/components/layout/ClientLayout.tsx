import { useState } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  Bike,
  LayoutDashboard,
  LogIn,
  LogOut,
  MapPin,
  Phone,
  ShoppingBag,
  User as UserIcon,
  UserPlus,
  Wine,
} from 'lucide-react';
import { getCartApi } from '@/api/endpoints/cart.api';
import { Button } from '@/components/ui/Button';
import { RoleBadge } from '@/components/ui/Badge';
import { UserAvatar } from '@/components/ui/UserAvatar';
import { CartDrawer } from '@/components/cart/CartDrawer';
import { AddressesModal } from '@/components/addresses/AddressesModal';
import { CompletePhoneModal } from '@/components/auth/CompletePhoneModal';
import { useCartDrawerStore } from '@/store/useCartDrawerStore';
import { useSocket } from '@/hooks/useSocket';
import { useAuthStore } from '@/store/useAuthStore';
import { cn } from '@/utils/cn';

export function ClientLayout() {
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { openDrawer, openAddressModal, activeAddressLabel, resetCartUi } =
    useCartDrawerStore();
  const { user, isAuthenticated, logout } = useAuthStore();
  const { connected: socketConnected } = useSocket({ playRiderAlerts: false });
  const [isPhoneModalOpen, setIsPhoneModalOpen] = useState(false);

  const needsPhoneRegistration = Boolean(
    isAuthenticated && user && user.role !== 'ADMIN' && !user.phone?.trim(),
  );

  const { data: cart } = useQuery({
    queryKey: ['cart'],
    queryFn: getCartApi,
    enabled: isAuthenticated,
  });

  const cartItemCount = isAuthenticated
    ? (cart?.items?.reduce((sum, item) => sum + item.quantity, 0) ?? 0)
    : 0;

  const handleLogout = async () => {
    await logout();
    resetCartUi();
    queryClient.clear();
    toast.success('Sesión cerrada correctamente.');
    navigate('/login');
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-50 overflow-x-hidden">
      {/* Floating Navbar following ui-ux-pro-max rules */}
      <header className="sticky top-3 sm:top-4 z-40 px-3 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-7xl rounded-2xl border border-slate-200/80 dark:border-slate-800/80 bg-white/85 dark:bg-slate-900/85 backdrop-blur-md shadow-card px-3 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-2 sm:gap-4">
          {/* Brand Logo + Address Pill */}
          <div className="flex items-center gap-2.5 sm:gap-4 min-w-0">
            <Link
              to="/"
              className="flex items-center gap-2 sm:gap-2.5 group cursor-pointer shrink-0"
            >
              <div className="h-9 w-9 sm:h-10 sm:w-10 rounded-xl bg-orange-600 dark:bg-orange-500 text-white flex items-center justify-center shadow-warm transition-transform duration-200 group-hover:scale-105 shrink-0">
                <Wine className="w-4 h-4 sm:w-5 sm:h-5" />
              </div>
              <div>
                <span className="font-heading text-base sm:text-lg font-extrabold tracking-tight text-slate-900 dark:text-white whitespace-nowrap">
                  Delivery<span className="text-orange-600 dark:text-orange-400">Pro</span>
                </span>
              </div>
            </Link>

            {/* Clickable Active Delivery Address Pill */}
            <button
              type="button"
              onClick={openAddressModal}
              title="Haz clic para abrir tu libreta de direcciones y mapa"
              className="hidden md:flex items-center gap-2 rounded-xl bg-slate-100/80 hover:bg-orange-50 dark:bg-slate-800/70 dark:hover:bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 border border-slate-200/60 dark:border-slate-700/60 transition-colors cursor-pointer"
            >
              <MapPin className="w-3.5 h-3.5 text-orange-600 dark:text-orange-400 shrink-0" />
              <span className="truncate max-w-[190px]">{activeAddressLabel}</span>
            </button>
          </div>

          {/* Right Actions */}
          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            {isAuthenticated && (
              <span
                title={
                  socketConnected
                    ? 'Tiempo real conectado'
                    : 'Tiempo real desconectado'
                }
                className={cn(
                  'hidden sm:inline-block h-2.5 w-2.5 rounded-full shrink-0',
                  socketConnected ? 'bg-emerald-500' : 'bg-slate-400',
                )}
              />
            )}

            {isAuthenticated && user ? (
              <div className="flex items-center gap-1.5 sm:gap-2">
                {user.role === 'DELIVERY' && (
                  <Link
                    to="/delivery"
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50/80 dark:bg-blue-950/50 hover:bg-blue-100/80 dark:hover:bg-blue-900/60 h-9 px-2.5 sm:px-3 text-xs font-bold text-blue-700 dark:text-blue-300 transition-colors cursor-pointer"
                    title="Abrir tu panel de entregas como Mensajero"
                    aria-label="Abrir tu panel de entregas como Mensajero"
                  >
                    <Bike className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                    <span className="hidden md:inline">Rider App</span>
                  </Link>
                )}
                {user.role === 'ADMIN' && (
                  <Link
                    to="/admin"
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/80 dark:bg-emerald-950/50 hover:bg-emerald-100/80 dark:hover:bg-emerald-900/60 h-9 px-2.5 sm:px-3 text-xs font-bold text-emerald-700 dark:text-emerald-300 transition-colors cursor-pointer"
                    title="Abrir el Centro de Control Admin"
                    aria-label="Abrir el Centro de Control Admin"
                  >
                    <LayoutDashboard className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                    <span className="hidden md:inline">Panel Admin</span>
                  </Link>
                )}
                <Link
                  to="/profile"
                  title={user.name}
                  aria-label={`Mi perfil (${user.name})`}
                  className={cn(
                    'inline-flex items-center gap-1.5 sm:gap-2 rounded-xl border h-9 px-2 sm:px-3 text-xs font-semibold transition-colors cursor-pointer',
                    location.pathname === '/profile'
                      ? 'border-orange-500 bg-orange-50 dark:bg-orange-950/40 text-orange-700 dark:text-orange-300'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/80 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200',
                  )}
                >
                  <UserAvatar
                    src={user.avatarUrl}
                    name={user.name}
                    className="w-5 h-5 rounded-full shrink-0"
                    fallback={
                      <UserIcon className="w-3.5 h-3.5 text-orange-600 dark:text-orange-400 shrink-0" />
                    }
                  />
                  <span className="hidden sm:inline max-w-[100px] truncate">
                    {user.name}
                  </span>
                  <span className="hidden sm:inline-block">
                    <RoleBadge role={user.role} />
                  </span>
                </Link>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={handleLogout}
                  title="Cerrar sesión"
                  aria-label="Cerrar sesión"
                  className="h-9 w-9 text-slate-500 dark:text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                >
                  <LogOut className="w-4 h-4" />
                </Button>
              </div>
            ) : (
              <div className="flex items-center gap-1.5 sm:gap-2">
                <Link to="/login" className="inline-flex">
                  <Button
                    variant="ghost"
                    size="sm"
                    leftIcon={<LogIn className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />}
                    className="px-2.5 sm:px-3 text-slate-700 dark:text-slate-200 hover:text-orange-600 hover:bg-orange-50/70 dark:hover:bg-orange-950/30"
                  >
                    Ingresar
                  </Button>
                </Link>
                <Link to="/register" className="hidden sm:inline-flex">
                  <Button
                    variant="outline"
                    size="sm"
                    leftIcon={<UserPlus className="w-3.5 h-3.5 text-orange-600 dark:text-orange-400" />}
                    className="border-slate-200 dark:border-slate-700 hover:border-orange-300 hover:bg-orange-50/50 text-slate-800 dark:text-slate-200"
                  >
                    Registro
                  </Button>
                </Link>
              </div>
            )}

            <div className="hidden sm:block h-5 w-px bg-slate-200 dark:bg-slate-800" />

            <Button
              variant="primary"
              size="sm"
              onClick={openDrawer}
              leftIcon={<ShoppingBag className="w-4 h-4 shrink-0" />}
              className="shadow-sm px-2.5 sm:px-3"
            >
              <span className="hidden sm:inline">Carrito</span>
              <span className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-white/25 px-1.5 text-[11px] font-bold leading-none text-white">
                {cartItemCount}
              </span>
            </Button>
          </div>
        </div>
      </header>

      {needsPhoneRegistration && (
        <div
          role="region"
          aria-label="Registro de celular obligatorio"
          className="mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8 pt-6"
        >
          <div className="rounded-2xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/90 dark:bg-amber-950/40 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-amber-900 dark:text-amber-200">
            <div className="flex items-center gap-2.5">
              <Phone className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
              <span>
                <strong>Falta tu número de celular:</strong> regístralo ahora
                para poder confirmar tus pedidos y coordinar la entrega.
              </span>
            </div>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setIsPhoneModalOpen(true)}
              leftIcon={<Phone className="w-3.5 h-3.5" />}
              className="shrink-0"
            >
              Agregar celular
            </Button>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 mx-auto w-full max-w-7xl px-3 sm:px-6 lg:px-8 pt-6 sm:pt-8 pb-16 min-w-0">
        <Outlet />
      </main>

      {/* Slide-over Cart Drawer, Addresses Modal & Complete Phone Modal */}
      <CartDrawer />
      <AddressesModal />
      <CompletePhoneModal
        isOpen={isPhoneModalOpen}
        onClose={() => setIsPhoneModalOpen(false)}
      />

      {/* Footer */}
      <footer className="border-t border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-900 py-6">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500 dark:text-slate-400 text-center sm:text-left">
          <p>
            © 2026 <strong>DeliveryPro</strong> — Licores, Cigarrillos, Quesos y Charcutería a Domicilio ·{' '}
            <span className="font-mono text-[11px] text-slate-400 dark:text-slate-500">
              v{__APP_VERSION__}
            </span>
          </p>
          <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2">
            <Link to="/" className="hover:text-orange-600 cursor-pointer">
              Catálogo
            </Link>
            <Link to="/privacy" className="hover:text-orange-600 cursor-pointer">
              Privacidad
            </Link>
            <Link
              to="/delete-account"
              className="hover:text-orange-600 cursor-pointer"
            >
              Eliminar cuenta
            </Link>
            {isAuthenticated && (
              <Link
                to="/profile"
                className="hover:text-orange-600 cursor-pointer"
              >
                Mi Perfil
              </Link>
            )}
          </div>
        </div>
      </footer>
    </div>
  );
}
