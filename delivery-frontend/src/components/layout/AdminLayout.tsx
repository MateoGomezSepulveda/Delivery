import { NavLink, Link, Outlet, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  ArrowLeft,
  BarChart3,
  ClipboardList,
  FolderKanban,
  LogOut,
  Package,
  ShieldCheck,
  Store,
  Tag,
  Users,
} from 'lucide-react';
import { useAuthStore } from '@/store/useAuthStore';
import { useCartDrawerStore } from '@/store/useCartDrawerStore';
import { Button } from '@/components/ui/Button';
import { UserAvatar } from '@/components/ui/UserAvatar';
import { cn } from '@/utils/cn';

const sidebarLinks = [
  {
    label: 'Dashboard Analytics',
    mobileLabel: 'Resumen',
    icon: BarChart3,
    to: '/admin',
    end: true,
  },
  {
    label: 'Despacho de Pedidos',
    mobileLabel: 'Pedidos',
    icon: ClipboardList,
    to: '/admin/orders',
  },
  {
    label: 'Catálogo Productos',
    mobileLabel: 'Productos',
    icon: Package,
    to: '/admin/products',
  },
  {
    label: 'Categorías',
    mobileLabel: 'Categorías',
    icon: FolderKanban,
    to: '/admin/categories',
  },
  {
    label: 'Cupones y Promos',
    mobileLabel: 'Cupones',
    icon: Tag,
    to: '/admin/coupons',
  },
  {
    label: 'Usuarios y Roles',
    mobileLabel: 'Usuarios',
    icon: Users,
    to: '/admin/users',
  },
];

export function AdminLayout() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user, logout } = useAuthStore();
  const displayName = user?.name?.trim() || 'Administrador';

  const handleLogout = async () => {
    await logout();
    useCartDrawerStore.getState().resetCartUi();
    queryClient.clear();
    toast.success('Sesión cerrada correctamente.');
    navigate('/login');
  };

  return (
    <div className="min-h-screen flex bg-slate-100 dark:bg-slate-950 text-slate-900 dark:text-slate-50 overflow-x-hidden">
      <aside className="hidden md:flex w-64 shrink-0 flex-col border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
        <Link
          to="/profile"
          title={`Perfil de ${displayName}`}
          className="group flex items-center gap-3 px-2 py-2 border-b border-slate-100 dark:border-slate-800 pb-4 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors cursor-pointer"
        >
          <UserAvatar
            src={user?.avatarUrl}
            name={displayName}
            className="h-11 w-11 rounded-full shrink-0 ring-2 ring-emerald-500/25 shadow-sm text-sm"
          />
          <div className="min-w-0 flex-1">
            <span
              className="font-heading text-sm font-extrabold text-slate-900 dark:text-white block truncate group-hover:text-orange-600 dark:group-hover:text-orange-400 transition-colors"
              title={displayName}
            >
              {displayName}
            </span>
          </div>
        </Link>

        <nav className="mt-6 flex-1 space-y-1">
          {sidebarLinks.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  cn(
                    'flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm transition-colors cursor-pointer',
                    isActive
                      ? 'bg-orange-50 dark:bg-orange-950/50 text-orange-600 dark:text-orange-400 font-semibold'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium',
                  )
                }
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
          <Link
            to="/"
            className="group flex items-center justify-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 shadow-sm hover:border-orange-200 dark:hover:border-orange-500/40 hover:bg-orange-50/60 dark:hover:bg-orange-950/30 hover:text-orange-600 dark:hover:text-orange-400 transition-all duration-200 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4 text-slate-500 dark:text-slate-400 group-hover:text-orange-600 dark:group-hover:text-orange-400 group-hover:-translate-x-0.5 transition-transform duration-200" />
            <span>Volver al Portal Cliente</span>
          </Link>
          <p className="text-center font-mono text-[11px] text-slate-400 dark:text-slate-500">
            DeliveryPro Web · v{__APP_VERSION__}
          </p>
        </div>
      </aside>

      <div className="flex-1 flex flex-col min-w-0">
        {/* Cabecera compacta móvil idéntica a delivery-mobile/app/admin/_layout.tsx + header escritorio */}
        <header className="sticky top-0 z-30 h-16 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3.5 sm:px-6 flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <Link
              to="/profile"
              className="md:hidden flex items-center gap-2.5 min-w-0 flex-1 cursor-pointer"
              title={`Perfil de ${displayName}`}
            >
              <div className="h-9 w-9 rounded-xl bg-orange-50 dark:bg-orange-950/50 text-orange-600 dark:text-orange-400 flex items-center justify-center shrink-0">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1">
                <span className="font-heading text-base font-extrabold text-slate-900 dark:text-white block leading-tight truncate">
                  Panel Admin
                </span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 block truncate">
                  {displayName} · v{__APP_VERSION__}
                </span>
              </div>
            </Link>
            <h1 className="hidden md:block text-base font-bold truncate">
              Centro de Control Ejecutivo
            </h1>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Link
              to="/"
              aria-label="Ir al catálogo de tienda"
              className="md:hidden inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-2 text-xs font-bold text-slate-800 dark:text-slate-100 hover:border-orange-300 dark:hover:border-orange-600 transition-colors cursor-pointer"
            >
              <Store className="w-3.5 h-3.5 shrink-0" />
              <span>Tienda</span>
            </Link>
            <button
              type="button"
              onClick={handleLogout}
              aria-label="Cerrar sesión"
              title="Cerrar sesión"
              className="md:hidden h-9 w-9 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-400 flex items-center justify-center hover:bg-red-100 dark:hover:bg-red-950/70 transition-colors cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
            </button>
            <Button
              variant="ghost"
              size="sm"
              onClick={handleLogout}
              aria-label="Cerrar sesión"
              title="Cerrar sesión"
              leftIcon={<LogOut className="w-4 h-4 shrink-0" />}
              className="hidden md:inline-flex px-3 text-slate-600 dark:text-slate-300 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 dark:hover:text-red-400"
            >
              <span>Cerrar sesión</span>
            </Button>
          </div>
        </header>

        <main className="flex-1 p-3.5 pb-24 md:p-6 md:pb-6 max-w-7xl w-full mx-auto min-w-0">
          <Outlet />
        </main>

        {/* Bottom Tab Bar fija móvil replicando delivery-mobile/app/admin/_layout.tsx */}
        <nav
          aria-label="Navegación panel administrador"
          className="md:hidden fixed bottom-0 inset-x-0 z-40 border-t border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_20px_-6px_rgba(15,23,42,0.12)]"
        >
          <div className="grid grid-cols-6">
            {sidebarLinks.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  className={({ isActive }) =>
                    cn(
                      'relative flex flex-col items-center justify-center gap-0.5 py-2 px-0.5 text-[10px] font-semibold transition-colors cursor-pointer min-w-0',
                      isActive
                        ? 'text-orange-600 dark:text-orange-400'
                        : 'text-slate-400 dark:text-slate-500 hover:text-slate-700 dark:hover:text-slate-300',
                    )
                  }
                >
                  {({ isActive }) => (
                    <>
                      {isActive && (
                        <span className="absolute top-0 left-1/2 -translate-x-1/2 h-0.5 w-7 rounded-full bg-orange-600 dark:bg-orange-400" />
                      )}
                      <Icon className="w-[18px] h-[18px] shrink-0" />
                      <span className="truncate max-w-full leading-tight">
                        {item.mobileLabel}
                      </span>
                    </>
                  )}
                </NavLink>
              );
            })}
          </div>
        </nav>
      </div>
    </div>
  );
}
