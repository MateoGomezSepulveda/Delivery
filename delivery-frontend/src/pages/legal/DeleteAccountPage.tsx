import React, { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Lock,
  LogIn,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { deleteMyAccountApi } from '@/api/endpoints/users.api';
import { clearStoredTokens, extractErrorMessage } from '@/api/axios.client';
import { useAuthStore } from '@/store/useAuthStore';
import { useCartDrawerStore } from '@/store/useCartDrawerStore';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';

export function DeleteAccountPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const { user, isAuthenticated, logout } = useAuthStore();
  const { resetCartUi } = useCartDrawerStore();

  const [password, setPassword] = useState('');
  const [reason, setReason] = useState('');
  const [confirmWord, setConfirmWord] = useState('');
  const [isDeleting, setIsDeleting] = useState(false);
  const [deletedDone, setDeletedDone] = useState(false);

  const hasLocalPassword = Boolean(
    !user?.authProviders?.length || user.authProviders.includes('local'),
  );

  const handleDeleteAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (confirmWord.trim().toUpperCase() !== 'ELIMINAR') {
      toast.error('Confirmación requerida', {
        description:
          'Escribe la palabra ELIMINAR para confirmar el borrado permanente.',
      });
      return;
    }

    setIsDeleting(true);
    try {
      await deleteMyAccountApi({
        password: password.trim() || undefined,
        reason: reason.trim() || undefined,
      });
      await logout().catch(() => undefined);
      clearStoredTokens();
      resetCartUi();
      queryClient.clear();
      setDeletedDone(true);
      toast.success('Tu cuenta fue eliminada correctamente.');
    } catch (err) {
      toast.error('No se pudo eliminar tu cuenta', {
        description: extractErrorMessage(err),
      });
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <Link
        to="/privacy"
        className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-orange-600 dark:text-slate-400 dark:hover:text-orange-400 transition-colors cursor-pointer"
      >
        <ArrowLeft className="w-4 h-4" />
        Ver Política de Privacidad
      </Link>

      <section className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 shadow-card space-y-6">
        <div className="flex items-start gap-4 border-b border-slate-100 dark:border-slate-800 pb-5">
          <div className="h-12 w-12 rounded-2xl bg-red-50 dark:bg-red-950/50 text-red-600 dark:text-red-400 flex items-center justify-center shrink-0">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h1 className="font-heading text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white">
              Eliminación de Cuenta y Datos
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Proceso oficial de borrado permanente para usuarios de DeliveryPro
              (Web y App Android).
            </p>
          </div>
        </div>

        <div className="rounded-2xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/80 dark:bg-amber-950/30 p-4 text-xs leading-relaxed text-amber-900 dark:text-amber-200 space-y-2">
          <div className="flex items-center gap-2 font-bold text-sm">
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
            ¿Qué sucede cuando eliminas tu cuenta?
          </div>
          <ul className="list-disc pl-5 space-y-1">
            <li>
              <strong>Se eliminan de inmediato:</strong> tu nombre, correo,
              celular, foto de perfil en AWS S3, direcciones guardadas, carrito
              activo, perfil de repartidor y tokens de sesión/push.
            </li>
            <li>
              <strong>Se conservan anonimizados:</strong> los registros
              contables de pedidos completados (sin datos personales
              identificables).
            </li>
            <li>
              <strong>Requisito:</strong> no debes tener pedidos activos en
              curso; si los tienes, espera a que finalicen o cancélalos primero.
            </li>
          </ul>
        </div>

        {deletedDone ? (
          <div
            role="status"
            className="rounded-2xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/80 dark:bg-emerald-950/30 p-6 text-center space-y-3"
          >
            <CheckCircle2 className="w-10 h-10 text-emerald-600 dark:text-emerald-400 mx-auto" />
            <h2 className="font-heading text-lg font-bold text-slate-900 dark:text-white">
              Cuenta eliminada definitivamente
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Tus datos personales fueron borrados y tu sesión se cerró en todos
              los dispositivos.
            </p>
            <Button
              type="button"
              variant="primary"
              onClick={() => navigate('/', { replace: true })}
            >
              Ir al inicio
            </Button>
          </div>
        ) : !isAuthenticated ? (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 p-6 space-y-4 text-center">
            <p className="text-sm text-slate-700 dark:text-slate-300">
              Para verificar que eres el titular de la cuenta y procesarla
              automáticamente, inicia sesión primero.
            </p>
            <Button
              type="button"
              variant="primary"
              leftIcon={<LogIn className="w-4 h-4" />}
              onClick={() => navigate('/login', { state: { from: location } })}
            >
              Iniciar sesión para eliminar mi cuenta
            </Button>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              ¿No puedes acceder a tu cuenta? Escribe desde tu correo registrado
              a{' '}
              <a
                href="mailto:mateos2090@gmail.com"
                className="font-semibold text-orange-600 dark:text-orange-400 underline"
              >
                mateos2090@gmail.com
              </a>
              .
            </p>
          </div>
        ) : (
          <form onSubmit={handleDeleteAccount} className="space-y-4">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
              Sesión activa:{' '}
              <strong className="text-slate-900 dark:text-white">
                {user?.email}
              </strong>
            </div>

            {hasLocalPassword && (
              <Input
                label="Contraseña actual (opcional para verificación adicional)"
                type="password"
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                leftIcon={<Lock className="w-4 h-4" />}
                autoComplete="current-password"
              />
            )}

            <div className="space-y-1.5">
              <label
                htmlFor="delete-reason"
                className="block text-sm font-semibold text-slate-700 dark:text-slate-200"
              >
                Motivo (opcional)
              </label>
              <textarea
                id="delete-reason"
                rows={3}
                maxLength={300}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Cuéntanos brevemente por qué deseas eliminar tu cuenta..."
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-red-500/40 focus:border-red-500"
              />
            </div>

            <Input
              label='Escribe "ELIMINAR" para confirmar'
              type="text"
              placeholder="ELIMINAR"
              value={confirmWord}
              onChange={(e) => setConfirmWord(e.target.value)}
              required
            />

            <Button
              type="submit"
              variant="danger"
              size="lg"
              isLoading={isDeleting}
              disabled={confirmWord.trim().toUpperCase() !== 'ELIMINAR'}
              className="w-full"
              leftIcon={<Trash2 className="w-4 h-4" />}
            >
              Eliminar mi cuenta permanentemente
            </Button>
          </form>
        )}
      </section>
    </div>
  );
}
