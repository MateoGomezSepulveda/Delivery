import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Calendar, Copy, Pencil, Plus, Tag, Trash2 } from 'lucide-react';
import {
  createCouponApi,
  deleteCouponApi,
  getCouponsApi,
  updateCouponApi,
} from '@/api/endpoints/coupons.api';
import { extractErrorMessage } from '@/api/axios.client';
import type { Coupon, DiscountType } from '@/types/order.types';
import { formatCurrency } from '@/utils/formatters';
import { useIsMobile } from '@/hooks/useIsMobile';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { Badge } from '@/components/ui/Badge';

interface CouponForm {
  code: string;
  discountType: DiscountType;
  discountValue: string;
  minOrderAmount: string;
  maxDiscountAmount: string;
  expirationDate: string;
  usageLimit: string;
  isActive: boolean;
}

function defaultExpirationDate(): string {
  const date = new Date();
  date.setMonth(date.getMonth() + 3);
  return date.toISOString().slice(0, 10);
}

function sanitizeNumericInput(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  return digits ? String(Number(digits)) : '';
}

const EMPTY: CouponForm = {
  code: '',
  discountType: 'PERCENTAGE',
  discountValue: '10',
  minOrderAmount: '',
  maxDiscountAmount: '',
  expirationDate: defaultExpirationDate(),
  usageLimit: '',
  isActive: true,
};

export function AdminCouponsPage() {
  const queryClient = useQueryClient();
  const isMobile = useIsMobile();
  const [isOpen, setIsOpen] = useState(false);
  const [editing, setEditing] = useState<Coupon | null>(null);
  const [form, setForm] = useState<CouponForm>(EMPTY);

  const { data: coupons = [], isLoading } = useQuery({
    queryKey: ['admin-coupons'],
    queryFn: getCouponsApi,
  });

  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: ['admin-coupons'] });

  const saveMutation = useMutation({
    mutationFn: () => {
      const cleanCode = form.code.trim().replace(/\s+/g, '').toUpperCase();
      const parsedDiscount = Number(form.discountValue);
      const parsedMinOrder = form.minOrderAmount
        ? Number(form.minOrderAmount)
        : 0;
      const parsedMaxDiscount = form.maxDiscountAmount
        ? Number(form.maxDiscountAmount)
        : editing
          ? null
          : undefined;
      const parsedUsageLimit = form.usageLimit
        ? Number(form.usageLimit)
        : editing
          ? null
          : undefined;

      const payload = {
        code: cleanCode,
        discountType: form.discountType,
        discountValue: parsedDiscount,
        minOrderAmount: parsedMinOrder,
        ...(parsedMaxDiscount !== undefined
          ? { maxDiscountAmount: parsedMaxDiscount }
          : {}),
        // Expira al final del día hora Colombia (UTC-5) para no vencer 5 horas antes
        expirationDate: new Date(
          `${form.expirationDate}T23:59:59-05:00`,
        ).toISOString(),
        ...(parsedUsageLimit !== undefined
          ? { usageLimit: parsedUsageLimit }
          : {}),
        isActive: form.isActive,
      };
      return editing
        ? updateCouponApi(editing._id, payload)
        : createCouponApi(payload);
    },
    onSuccess: () => {
      refresh();
      setIsOpen(false);
      toast.success(editing ? 'Cupón actualizado' : 'Cupón creado');
    },
    onError: (err) =>
      toast.error('No se pudo guardar el cupón', {
        description: extractErrorMessage(err),
      }),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteCouponApi(id),
    onSuccess: () => {
      refresh();
      toast.success('Cupón eliminado');
    },
    onError: (err) =>
      toast.error('No se pudo eliminar', { description: extractErrorMessage(err) }),
  });

  const toggleActiveMutation = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      updateCouponApi(id, { isActive }),
    onSuccess: () => {
      refresh();
    },
    onError: (err) =>
      toast.error('No se pudo actualizar el estado del cupón', {
        description: extractErrorMessage(err),
      }),
  });

  const open = (c: Coupon | null) => {
    setEditing(c);
    setForm(
      c
        ? {
            code: c.code,
            discountType: c.discountType,
            discountValue: String(c.discountValue),
            minOrderAmount: c.minOrderAmount ? String(c.minOrderAmount) : '',
            maxDiscountAmount: c.maxDiscountAmount
              ? String(c.maxDiscountAmount)
              : '',
            expirationDate: c.expirationDate.slice(0, 10),
            usageLimit: c.usageLimit ? String(c.usageLimit) : '',
            isActive: c.isActive,
          }
        : { ...EMPTY, expirationDate: defaultExpirationDate() },
    );
    setIsOpen(true);
  };

  const handleCopyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      toast.success(`Código ${code} copiado`);
    } catch {
      toast.info(`Código de cupón: ${code}`);
    }
  };

  return (
    <div className="space-y-4 sm:space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-heading text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white">
            {isMobile ? `Cupones (${coupons.length})` : 'Cupones y promos'}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Códigos promocionales y límites de uso
          </p>
        </div>
        <Button
          size={isMobile ? 'sm' : 'md'}
          onClick={() => open(null)}
          leftIcon={<Plus className="w-4 h-4" />}
          className="shrink-0"
        >
          {isMobile ? 'Nuevo' : 'Nuevo cupón'}
        </Button>
      </div>

      {isMobile ? (
        <div className="space-y-2.5">
          {isLoading && (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 text-center text-sm text-slate-500">
              Cargando...
            </div>
          )}
          {!isLoading && coupons.length === 0 && (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center space-y-2">
              <div className="h-12 w-12 rounded-2xl bg-orange-50 dark:bg-orange-950/50 text-orange-600 mx-auto flex items-center justify-center">
                <Tag className="w-6 h-6" />
              </div>
              <p className="font-heading font-bold text-slate-900 dark:text-white">
                No hay cupones registrados
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Crea promociones porcentuales o de monto fijo para tus clientes.
              </p>
            </div>
          )}
          {coupons.map((c) => {
            const expired =
              Boolean(c.expirationDate) &&
              new Date(c.expirationDate).getTime() < Date.now();

            return (
              <article
                key={c._id}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 space-y-2.5 shadow-sm"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="h-9 w-9 rounded-xl bg-orange-50 dark:bg-orange-950/50 text-orange-600 dark:text-orange-400 flex items-center justify-center shrink-0">
                      <Tag className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="font-heading font-extrabold text-sm tracking-wide text-slate-900 dark:text-white truncate">
                        {c.code}
                      </p>
                      <p className="text-xs font-bold text-orange-600 dark:text-orange-400">
                        {c.discountType === 'PERCENTAGE'
                          ? `${c.discountValue}% de descuento`
                          : `${formatCurrency(c.discountValue)} de descuento`}
                      </p>
                    </div>
                  </div>
                  {expired ? (
                    <Badge variant="danger">Vencido</Badge>
                  ) : c.isActive ? (
                    <Badge variant="success">Activo</Badge>
                  ) : (
                    <Badge variant="neutral">Inactivo</Badge>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  <span>Mínimo: {formatCurrency(c.minOrderAmount ?? 0)}</span>
                  <span>
                    Usos: {c.usedCount ?? 0} / {c.usageLimit ?? '∞'}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Calendar className="w-3 h-3 shrink-0" />
                    <span>Vence: {c.expirationDate.slice(0, 10)}</span>
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-slate-100 dark:border-slate-800">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      role="switch"
                      aria-checked={Boolean(c.isActive)}
                      aria-label={`Activar o pausar cupón ${c.code}`}
                      disabled={toggleActiveMutation.isPending}
                      onClick={() =>
                        toggleActiveMutation.mutate({
                          id: c._id,
                          isActive: !c.isActive,
                        })
                      }
                      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none disabled:opacity-50 ${
                        c.isActive
                          ? 'bg-emerald-500'
                          : 'bg-slate-300 dark:bg-slate-700'
                      }`}
                    >
                      <span
                        className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ${
                          c.isActive ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                    <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                      {c.isActive ? 'Habilitado' : 'Pausado'}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      aria-label={`Editar cupón ${c.code}`}
                      onClick={() => open(c)}
                      className="h-9 w-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 flex items-center justify-center hover:border-orange-300 hover:text-orange-600 transition-colors cursor-pointer"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Eliminar cupón ${c.code}`}
                      onClick={() => {
                        if (window.confirm(`¿Eliminar ${c.code}?`))
                          deleteMutation.mutate(c._id);
                      }}
                      className="h-9 w-9 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-400 flex items-center justify-center hover:bg-red-100 dark:hover:bg-red-950/70 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs uppercase tracking-wider text-slate-500 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="p-3">Código</th>
                <th className="p-3">Descuento</th>
                <th className="p-3">Mínimo</th>
                <th className="p-3">Usos</th>
                <th className="p-3">Vence</th>
                <th className="p-3">Estado</th>
                <th className="p-3 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {isLoading && (
                <tr>
                  <td colSpan={7} className="p-6 text-center text-slate-500">
                    Cargando...
                  </td>
                </tr>
              )}
              {coupons.map((c) => {
                const expired =
                  Boolean(c.expirationDate) &&
                  new Date(c.expirationDate).getTime() < Date.now();
                return (
                <tr
                  key={c._id}
                  className="border-b last:border-0 border-slate-100 dark:border-slate-800"
                >
                  <td className="p-3 font-mono font-bold">
                    <div className="inline-flex items-center gap-1.5">
                      <span>{c.code}</span>
                      <button
                        type="button"
                        onClick={() => void handleCopyCode(c.code)}
                        aria-label={`Copiar código ${c.code}`}
                        title="Copiar código"
                        className="p-1 rounded-md text-slate-400 hover:text-orange-600 hover:bg-orange-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </td>
                  <td className="p-3">
                    {c.discountType === 'PERCENTAGE'
                      ? `${c.discountValue}%`
                      : formatCurrency(c.discountValue)}
                  </td>
                  <td className="p-3">{formatCurrency(c.minOrderAmount ?? 0)}</td>
                  <td className="p-3">
                    {c.usedCount}/{c.usageLimit ?? '∞'}
                  </td>
                  <td className="p-3">{c.expirationDate.slice(0, 10)}</td>
                  <td className="p-3">
                    <div className="flex items-center gap-2">
                      {expired ? (
                        <Badge variant="danger">Vencido</Badge>
                      ) : c.isActive ? (
                        <Badge variant="success">Activo</Badge>
                      ) : (
                        <Badge variant="neutral">Inactivo</Badge>
                      )}
                      <button
                        type="button"
                        role="switch"
                        aria-checked={Boolean(c.isActive)}
                        aria-label={`Activar o pausar cupón ${c.code}`}
                        disabled={toggleActiveMutation.isPending}
                        onClick={() =>
                          toggleActiveMutation.mutate({
                            id: c._id,
                            isActive: !c.isActive,
                          })
                        }
                        className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none disabled:opacity-50 ${
                          c.isActive
                            ? 'bg-emerald-500'
                            : 'bg-slate-300 dark:bg-slate-700'
                        }`}
                      >
                        <span
                          className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow ring-0 transition duration-200 ${
                            c.isActive ? 'translate-x-4' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>
                  </td>
                  <td className="p-3">
                    <div className="flex justify-end gap-1">
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={`Editar cupón ${c.code}`}
                        onClick={() => open(c)}
                      >
                        <Pencil className="w-4 h-4" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={`Eliminar cupón ${c.code}`}
                        onClick={() => {
                          if (window.confirm(`¿Eliminar ${c.code}?`))
                            deleteMutation.mutate(c._id);
                        }}
                      >
                        <Trash2 className="w-4 h-4 text-red-600" />
                      </Button>
                    </div>
                  </td>
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <Modal
        isOpen={isOpen}
        onClose={() => setIsOpen(false)}
        title={editing ? 'Editar cupón' : 'Nuevo cupón'}
        size="md"
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            const val = Number(form.discountValue);
            if (!form.code.trim() || !form.expirationDate) {
              toast.warning('Código y fecha de expiración son obligatorios');
              return;
            }
            if (!form.discountValue || !Number.isFinite(val) || val <= 0) {
              toast.warning('El valor del descuento debe ser mayor a 0');
              return;
            }
            if (form.discountType === 'PERCENTAGE' && val > 100) {
              toast.warning('El porcentaje no puede superar 100%');
              return;
            }
            saveMutation.mutate();
          }}
        >
          <Input
            label="Código"
            placeholder="Ej. BIENVENIDA10"
            value={form.code}
            onChange={(e) =>
              setForm({
                ...form,
                code: e.target.value.replace(/\s+/g, '').toUpperCase(),
              })
            }
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400">
                Tipo
              </label>
              <select
                value={form.discountType}
                onChange={(e) =>
                  setForm({ ...form, discountType: e.target.value as DiscountType })
                }
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2.5 text-sm"
              >
                <option value="PERCENTAGE">Porcentaje (%)</option>
                <option value="FIXED">Monto fijo (COP)</option>
              </select>
            </div>
            <Input
              label={
                form.discountType === 'PERCENTAGE'
                  ? 'Valor (%)'
                  : 'Valor (COP)'
              }
              type="text"
              inputMode="numeric"
              placeholder={form.discountType === 'PERCENTAGE' ? '10' : '10000'}
              value={form.discountValue}
              onChange={(e) =>
                setForm({
                  ...form,
                  discountValue: sanitizeNumericInput(e.target.value),
                })
              }
            />
            <Input
              label="Compra mínima (Opcional)"
              type="text"
              inputMode="numeric"
              placeholder="0 (sin mínimo)"
              value={form.minOrderAmount}
              onChange={(e) =>
                setForm({
                  ...form,
                  minOrderAmount: sanitizeNumericInput(e.target.value),
                })
              }
            />
            <Input
              label="Tope de descuento (Opcional)"
              type="text"
              inputMode="numeric"
              placeholder="Sin tope"
              value={form.maxDiscountAmount}
              onChange={(e) =>
                setForm({
                  ...form,
                  maxDiscountAmount: sanitizeNumericInput(e.target.value),
                })
              }
            />
            <Input
              label="Vence"
              type="date"
              value={form.expirationDate}
              onChange={(e) => setForm({ ...form, expirationDate: e.target.value })}
            />
            <Input
              label="Límite de usos (Opcional)"
              type="text"
              inputMode="numeric"
              placeholder="Ilimitado"
              value={form.usageLimit}
              onChange={(e) =>
                setForm({
                  ...form,
                  usageLimit: sanitizeNumericInput(e.target.value),
                })
              }
            />
          </div>
          <label className="flex items-center gap-2 text-sm cursor-pointer">
            <input
              type="checkbox"
              checked={form.isActive}
              onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
            />
            Cupón activo
          </label>
          <div className="grid grid-cols-2 sm:flex sm:justify-end gap-2 pt-1">
            <Button
              type="button"
              variant="outline"
              onClick={() => setIsOpen(false)}
              className="w-full sm:w-auto"
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              isLoading={saveMutation.isPending}
              className="w-full sm:w-auto"
            >
              Guardar
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
