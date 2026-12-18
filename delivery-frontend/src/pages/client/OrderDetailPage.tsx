import { useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  AlertTriangle,
  ArrowLeft,
  Banknote,
  CheckCircle2,
  Clock,
  CreditCard,
  FileDown,
  Mail,
  MapPin,
  Package,
  Printer,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Star,
  Truck,
  XCircle,
} from 'lucide-react';
import {
  cancelOrderApi,
  downloadOrderInvoicePdfApi,
  getAllowedOrderTransitions,
  getOrderByIdApi,
  type InvoicePrintFormat,
  payOrderApi,
  sendOrderInvoiceApi,
  switchOrderPaymentMethodApi,
  updateOrderStatusAdminApi,
} from '@/api/endpoints/orders.api';
import { clearRecentProductMutations } from '@/api/endpoints/products.api';
import { extractErrorMessage } from '@/api/axios.client';
import type { OrderStatus } from '@/types/api.types';
import type { Product } from '@/types/catalog.types';
import { useAuthStore } from '@/store/useAuthStore';
import { formatCurrency, formatDateTime } from '@/utils/formatters';
import { Button } from '@/components/ui/Button';
import { OrderStatusBadge, PaymentMethodBadge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { EmptyState } from '@/components/ui/EmptyState';
import { ReviewFormModal } from '@/components/orders/ReviewFormModal';
import { LiveTrackingMap } from '@/components/orders/LiveTrackingMap';
import { PrintableOrderInvoice } from '@/components/orders/PrintableOrderInvoice';
import { cn } from '@/utils/cn';

const TIMELINE_STEPS: {
  key: OrderStatus;
  label: string;
  desc: string;
  icon: React.ReactNode;
}[] = [
  {
    key: 'PENDING',
    label: 'Recibido',
    desc: 'Orden registrada',
    icon: <Clock className="w-4 h-4" />,
  },
  {
    key: 'PAID',
    label: 'Pagado',
    desc: 'Pago verificado',
    icon: <CreditCard className="w-4 h-4" />,
  },
  {
    key: 'CONFIRMED',
    label: 'Confirmado',
    desc: 'Listo para despacho',
    icon: <ShieldCheck className="w-4 h-4" />,
  },
  {
    key: 'OUT_FOR_DELIVERY',
    label: 'En Camino',
    desc: 'Repartidor en ruta',
    icon: <Truck className="w-4 h-4" />,
  },
  {
    key: 'DELIVERED',
    label: 'Entregado',
    desc: 'Pedido completado',
    icon: <CheckCircle2 className="w-4 h-4" />,
  },
];

const CASH_TIMELINE_STEPS: {
  key: OrderStatus;
  label: string;
  desc: string;
  icon: React.ReactNode;
}[] = [
  {
    key: 'PENDING',
    label: 'Recibido',
    desc: 'Orden registrada',
    icon: <Clock className="w-4 h-4" />,
  },
  {
    key: 'CONFIRMED',
    label: 'Confirmado',
    desc: 'Listo para despacho',
    icon: <ShieldCheck className="w-4 h-4" />,
  },
  {
    key: 'OUT_FOR_DELIVERY',
    label: 'En Camino',
    desc: 'Pago al recibir',
    icon: <Truck className="w-4 h-4" />,
  },
  {
    key: 'DELIVERED',
    label: 'Entregado',
    desc: 'Pagado en efectivo',
    icon: <CheckCircle2 className="w-4 h-4" />,
  },
];

const ADMIN_ACTION_LABELS: Partial<Record<OrderStatus, string>> = {
  PAID: 'Marcar Pagado',
  CONFIRMED: 'Confirmar Pedido',
  OUT_FOR_DELIVERY: 'Despachar (yo mismo)',
  DELIVERED: 'Marcar Entregado',
  CANCELLED: 'Cancelar',
  PENDING: 'Reabrir',
};

function getStepIndex(
  steps: { key: OrderStatus }[],
  status: OrderStatus,
): number {
  const normalizedStatus: OrderStatus =
    status === 'PREPARING' ? 'CONFIRMED' : status;
  const idx = steps.findIndex((s) => s.key === normalizedStatus);
  return idx >= 0 ? idx : 0;
}

const INVOICE_FORMAT_STORAGE_KEY = 'deliverypro_invoice_format';

const INVOICE_FORMAT_OPTIONS: {
  value: InvoicePrintFormat;
  label: string;
}[] = [
  { value: 'letter', label: 'Carta' },
  { value: 'pos80', label: 'POS 80mm' },
  { value: 'pos58', label: 'POS 58mm' },
];

function resolveInitialInvoiceFormat(param: string | null): InvoicePrintFormat {
  const fromQuery = (param || '').trim().toLowerCase();
  if (fromQuery === 'pos80' || fromQuery === 'pos' || fromQuery === '80mm') {
    return 'pos80';
  }
  if (fromQuery === 'pos58' || fromQuery === '58mm') {
    return 'pos58';
  }
  if (fromQuery === 'letter') {
    return 'letter';
  }
  try {
    const saved = window.localStorage.getItem(INVOICE_FORMAT_STORAGE_KEY);
    if (saved === 'pos80' || saved === 'pos58' || saved === 'letter') {
      return saved;
    }
  } catch {
    // Ignorar en entornos sin localStorage
  }
  return 'letter';
}

export function OrderDetailPage() {
  const { id = '' } = useParams<{ id: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const hasAutoPrintedRef = useRef(false);
  const queryClient = useQueryClient();
  const { user } = useAuthStore();
  const [invoiceFormat, setInvoiceFormat] = useState<InvoicePrintFormat>(() =>
    resolveInitialInvoiceFormat(searchParams.get('format')),
  );

  const handleSelectInvoiceFormat = (next: InvoicePrintFormat) => {
    setInvoiceFormat(next);
    try {
      window.localStorage.setItem(INVOICE_FORMAT_STORAGE_KEY, next);
    } catch {
      // Ignorar errores de almacenamiento privado
    }
  };

  const [isCancelModalOpen, setIsCancelModalOpen] = useState(false);
  const [reviewTarget, setReviewTarget] = useState<{
    productId: string;
    productName: string;
  } | null>(null);
  const [reviewedProductIds, setReviewedProductIds] = useState<string[]>([]);

  const {
    data: order,
    isLoading,
    isError,
    refetch,
  } = useQuery({
    queryKey: ['order', id],
    queryFn: () => getOrderByIdApi(id),
    enabled: Boolean(id),
  });

  const payMutation = useMutation({
    mutationFn: () => payOrderApi(id),
    onSuccess: ({ paymentUrl }) => {
      if (paymentUrl) {
        toast.loading('Redirigiendo a MercadoPago Checkout Pro...');
        window.location.href = paymentUrl;
      }
    },
    onError: (err) => {
      toast.error('Error al generar preferencia de MercadoPago', {
        description: extractErrorMessage(err),
      });
    },
  });

  const switchToCashMutation = useMutation({
    mutationFn: () =>
      switchOrderPaymentMethodApi(id, { paymentMethod: 'CASH_ON_DELIVERY' }),
    onSuccess: (updatedOrder) => {
      queryClient.setQueryData(['order', id], updatedOrder);
      queryClient.invalidateQueries({ queryKey: ['my-orders'] });
      queryClient.invalidateQueries({ queryKey: ['admin-orders'] });
      toast.success('Cambiado a Efectivo Contraentrega', {
        description:
          'Tu pedido quedó listo para confirmación. Pagas en efectivo al recibirlo.',
      });
    },
    onError: (err) => {
      toast.error('No se pudo cambiar el método de pago', {
        description: extractErrorMessage(err),
      });
    },
  });

  const sendInvoiceMutation = useMutation({
    mutationFn: () => sendOrderInvoiceApi(id),
    onSuccess: (res) => {
      if (res.sent) {
        toast.success(`Factura ${res.invoiceNumber} enviada`, {
          description: `Enviamos el correo con PDF Carta + Tirilla POS 80mm a ${res.to}.`,
        });
      } else {
        toast.info(`Comprobante ${res.invoiceNumber} generado`, {
          description:
            'El correo se registró en modo local (sin servidor SMTP activo).',
        });
      }
    },
    onError: (err) => {
      toast.error('No se pudo enviar la factura por correo', {
        description: extractErrorMessage(err),
      });
    },
  });

  const downloadPdfMutation = useMutation({
    mutationFn: (format: InvoicePrintFormat) =>
      downloadOrderInvoicePdfApi(id, true, format),
    onSuccess: (blob, format) => {
      const invoiceCode = `DP-${id.slice(-6).toUpperCase()}`;
      const filename =
        format === 'pos80'
          ? `Tirilla-POS-80mm-${invoiceCode}.pdf`
          : format === 'pos58'
            ? `Tirilla-POS-58mm-${invoiceCode}.pdf`
            : `Factura-${invoiceCode}.pdf`;
      const blobUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(blobUrl), 4000);
      toast.success(`${filename} descargada`);
    },
    onError: (err) => {
      toast.error('No se pudo descargar la factura en PDF', {
        description: extractErrorMessage(err),
      });
    },
  });

  const handlePrintInvoice = () => {
    window.print();
  };

  useEffect(() => {
    if (
      order &&
      searchParams.get('print') === '1' &&
      !hasAutoPrintedRef.current
    ) {
      hasAutoPrintedRef.current = true;
      const timer = setTimeout(() => {
        window.print();
        const next = new URLSearchParams(searchParams);
        next.delete('print');
        setSearchParams(next, { replace: true });
      }, 250);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [order, searchParams, setSearchParams]);

  const cancelMutation = useMutation({
    mutationFn: () => cancelOrderApi(id),
    onSuccess: (updatedOrder) => {
      clearRecentProductMutations();
      queryClient.setQueryData(['order', id], updatedOrder);
      queryClient.invalidateQueries({ queryKey: ['my-orders'] });
      queryClient.invalidateQueries({ queryKey: ['products'] });
      queryClient.invalidateQueries({ queryKey: ['admin-products'] });
      queryClient.invalidateQueries({ queryKey: ['admin-dashboard'] });
      setIsCancelModalOpen(false);
      toast.success('Pedido cancelado correctamente');
    },
    onError: (err) => {
      toast.error('No se pudo cancelar el pedido', {
        description: extractErrorMessage(err),
      });
    },
  });

  const adminStatusMutation = useMutation({
    mutationFn: (nextStatus: OrderStatus) =>
      updateOrderStatusAdminApi(id, nextStatus),
    onSuccess: (updatedOrder) => {
      if (updatedOrder.status === 'CANCELLED') {
        clearRecentProductMutations();
        queryClient.invalidateQueries({ queryKey: ['products'] });
        queryClient.invalidateQueries({ queryKey: ['admin-products'] });
      }
      queryClient.setQueryData(['order', id], updatedOrder);
      queryClient.invalidateQueries({ queryKey: ['my-orders'] });
      queryClient.invalidateQueries({ queryKey: ['admin-dashboard'] });
      queryClient.invalidateQueries({ queryKey: ['admin-sales'] });
      queryClient.invalidateQueries({ queryKey: ['admin-top-products'] });
      toast.success(`Estado actualizado a ${updatedOrder.status}`, {
        description:
          'El cliente ha sido notificado en tiempo real sobre el avance de su pedido.',
      });
    },
    onError: (err) => {
      toast.error('Transición de estado no permitida', {
        description: extractErrorMessage(err),
      });
    },
  });

  if (isLoading) {
    return (
      <div className="py-20 text-center space-y-3">
        <div className="h-10 w-10 rounded-full border-2 border-orange-500 border-t-transparent animate-spin mx-auto" />
        <p className="text-sm text-slate-500">
          Cargando información del pedido...
        </p>
      </div>
    );
  }

  if (isError || !order) {
    return (
      <div className="max-w-lg mx-auto py-12">
        <EmptyState
          icon={<Package className="w-8 h-8" />}
          title="No encontramos este pedido"
          description="Verifica que el identificador de la orden sea válido o que pertenezca a tu cuenta."
          action={
            <Link to="/profile?tab=orders">
              <Button variant="primary">Volver a Mis Pedidos</Button>
            </Link>
          }
        />
      </div>
    );
  }

  const isCashOnDelivery = order.paymentMethod === 'CASH_ON_DELIVERY';
  const activeTimelineSteps = isCashOnDelivery
    ? CASH_TIMELINE_STEPS
    : TIMELINE_STEPS;
  const currentStepIndex = getStepIndex(activeTimelineSteps, order.status);
  const isTerminalNegative =
    order.status === 'CANCELLED' || order.status === 'FAILED';
  const canPay =
    !isCashOnDelivery &&
    (order.status === 'PENDING' || order.status === 'FAILED');
  const canCancel = order.status === 'PENDING';
  const canReview = order.status === 'DELIVERED';
  const isAdmin = user?.role === 'ADMIN';
  const allowedNextStatuses = getAllowedOrderTransitions(
    order.status,
    order.paymentMethod,
  );

  return (
    <div className="space-y-8">
      {/* Top Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <Link
            to="/profile?tab=orders"
            className="inline-flex items-center gap-1.5 text-xs font-bold text-orange-600 dark:text-orange-400 hover:underline mb-2 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Volver a Mis Pedidos
          </Link>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="font-heading text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight">
              Orden #{order._id.slice(-8).toUpperCase()}
            </h1>
            <OrderStatusBadge
              status={order.status}
              paymentMethod={order.paymentMethod}
            />
            <PaymentMethodBadge
              method={order.paymentMethod}
              paymentStatus={order.paymentStatus}
            />
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Creada el{' '}
            {order.createdAt ? formatDateTime(order.createdAt) : 'Hoy'} · ID
            completo: <span className="font-mono">{order._id}</span>
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => refetch()}
            leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
          >
            Actualizar Estado
          </Button>
        </div>
      </div>

      {/* Status Stepper Card */}
      <section className="rounded-3xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-card space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-heading text-lg font-extrabold text-slate-900 dark:text-white">
              Progreso de tu Pedido
            </h2>
            <p className="text-xs text-slate-500">
              Seguimiento paso a paso desde la confirmación hasta la puerta de tu casa
            </p>
          </div>
          {canReview && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 dark:bg-emerald-950/60 px-3 py-1 text-xs font-bold text-emerald-700 dark:text-emerald-300">
              <Sparkles className="w-3.5 h-3.5" />
              ¡Ya puedes calificar tus productos!
            </span>
          )}
        </div>

        {isTerminalNegative ? (
          <div className="rounded-2xl border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/30 p-4 flex items-center gap-3 text-red-800 dark:text-red-300">
            <XCircle className="w-6 h-6 text-red-600 shrink-0" />
            <div className="text-xs space-y-0.5">
              <p className="font-extrabold text-sm">
                {order.status === 'CANCELLED'
                  ? 'Este pedido fue cancelado'
                  : 'El pago de este pedido fue rechazado'}
              </p>
              <p>
                {order.status === 'CANCELLED'
                  ? 'No se realizarán cargos adicionales sobre esta orden.'
                  : 'Puedes reintentar el pago con MercadoPago usando el botón inferior.'}
              </p>
            </div>
          </div>
        ) : (
          <div
            className={cn(
              'grid grid-cols-2 sm:grid-cols-3 gap-3',
              isCashOnDelivery ? 'lg:grid-cols-4' : 'lg:grid-cols-5',
            )}
          >
            {activeTimelineSteps.map((step, index) => {
              const isCompleted = index < currentStepIndex;
              const isCurrent = index === currentStepIndex;

              return (
                <div
                  key={step.key}
                  className={cn(
                    'rounded-2xl border p-3.5 transition-all flex flex-col justify-between gap-2',
                    isCurrent
                      ? 'border-orange-500 bg-orange-50/70 dark:bg-orange-950/40 ring-2 ring-orange-500/20'
                      : isCompleted
                        ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/40 dark:bg-emerald-950/20'
                        : 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30 opacity-60',
                  )}
                >
                  <div className="flex items-center justify-between">
                    <div
                      className={cn(
                        'h-8 w-8 rounded-xl flex items-center justify-center',
                        isCurrent
                          ? 'bg-orange-600 text-white shadow-warm'
                          : isCompleted
                            ? 'bg-emerald-600 text-white'
                            : 'bg-slate-200 dark:bg-slate-700 text-slate-500',
                      )}
                    >
                      {step.icon}
                    </div>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      Paso {index + 1}
                    </span>
                  </div>
                  <div>
                    <p className="text-xs font-extrabold text-slate-900 dark:text-white">
                      {step.label}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {step.desc}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Admin Quick Status Transition Bar (For testing full order lifecycle & reviews!) */}
        {isAdmin && allowedNextStatuses.length > 0 && (
          <div className="rounded-2xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/60 dark:bg-emerald-950/25 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-0.5">
              <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-emerald-800 dark:text-emerald-300">
                <ShieldCheck className="w-4 h-4 text-emerald-600" />
                Consola Rápida de Estado (Modo Admin)
              </span>
              <p className="text-[11px] text-emerald-700/80 dark:text-emerald-400/80">
                Actualiza el estado del pedido rápidamente desde aquí.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {allowedNextStatuses.map((nextSt) => (
                <Button
                  key={nextSt}
                  size="sm"
                  variant={nextSt === 'CANCELLED' ? 'danger' : 'secondary'}
                  isLoading={adminStatusMutation.isPending}
                  onClick={() => adminStatusMutation.mutate(nextSt)}
                >
                  {ADMIN_ACTION_LABELS[nextSt] ?? `Pasar a ${nextSt}`}
                </Button>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Main Details 2-Column Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left: Items & Reviews */}
        <div className="lg:col-span-7 space-y-6">
          {order.status === 'OUT_FOR_DELIVERY' && (
            <LiveTrackingMap orderId={order._id} />
          )}
          <section className="rounded-3xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-card space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-heading text-lg font-extrabold text-slate-900 dark:text-white">
                Productos del Pedido ({order.items.length})
              </h3>
              {canReview && (
                <span className="text-xs font-semibold text-orange-600 dark:text-orange-400">
                  Haz clic en &ldquo;Calificar Producto&rdquo; para dejar tu reseña
                </span>
              )}
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {order.items.map((item, idx) => {
                const prod =
                  typeof item.productId === 'object' && item.productId !== null
                    ? (item.productId as Product)
                    : null;
                const prodId = prod ? prod._id : String(item.productId);
                const prodName = item.name || prod?.name || `Producto #${idx + 1}`;
                const prodImage = prod?.image;
                const alreadyReviewed = reviewedProductIds.includes(prodId);

                return (
                  <div
                    key={`${prodId}-${idx}`}
                    className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  >
                    <div className="flex items-center gap-3.5 min-w-0">
                      {prodImage ? (
                        <img
                          src={prodImage}
                          alt={prodName}
                          className="h-16 w-16 rounded-2xl object-cover bg-slate-100 shrink-0"
                        />
                      ) : (
                        <div className="h-16 w-16 rounded-2xl bg-orange-100 dark:bg-orange-950/60 text-orange-600 flex items-center justify-center shrink-0">
                          <Package className="w-6 h-6" />
                        </div>
                      )}
                      <div className="min-w-0">
                        <h4 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                          {prodName}
                        </h4>
                        <p className="text-xs text-slate-500">
                          {item.quantity} unidad(es) ×{' '}
                          {formatCurrency(item.price)}
                        </p>
                        <p className="text-xs font-extrabold text-orange-600 dark:text-orange-400 mt-0.5">
                          Subtotal: {formatCurrency(item.price * item.quantity)}
                        </p>
                      </div>
                    </div>

                    {canReview && (
                      <div className="shrink-0">
                        {alreadyReviewed ? (
                          <span className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 px-3 py-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-300">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Reseña Publicada
                          </span>
                        ) : (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() =>
                              setReviewTarget({
                                productId: prodId,
                                productName: prodName,
                              })
                            }
                            leftIcon={
                              <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-500" />
                            }
                          >
                            Calificar Producto
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        </div>

        {/* Right: Delivery Info, Payment & Cancellation */}
        <div className="lg:col-span-5 space-y-6">
          <section className="rounded-3xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-card space-y-5">
            <h3 className="font-heading text-lg font-extrabold text-slate-900 dark:text-white">
              Resumen de Entrega y Pago
            </h3>

            <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/50 p-4 space-y-2">
              <span className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                <MapPin className="w-3.5 h-3.5 text-orange-600" />
                Dirección de Destino
              </span>
              <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                {order.address || 'Dirección registrada por el cliente'}
              </p>
            </div>

            <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/50 p-4 space-y-2">
              <span className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                {isCashOnDelivery ? (
                  <Banknote className="w-3.5 h-3.5 text-emerald-600" />
                ) : (
                  <CreditCard className="w-3.5 h-3.5 text-orange-600" />
                )}
                Método de Pago
              </span>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <PaymentMethodBadge
                  method={order.paymentMethod}
                  paymentStatus={order.paymentStatus}
                />
                {isCashOnDelivery &&
                  order.cashAmountGiven &&
                  order.cashAmountGiven > 0 && (
                    <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                      Pagas con {formatCurrency(order.cashAmountGiven)}
                      {order.changeDue && order.changeDue > 0
                        ? ` · Vueltas: ${formatCurrency(order.changeDue)}`
                        : ' · Pago exacto'}
                    </span>
                  )}
              </div>
            </div>

            <div className="space-y-2 border-t border-b border-slate-200 dark:border-slate-800 py-4 text-sm">
              <div className="flex items-center justify-between text-slate-500">
                <span>Subtotal Productos ({order.items.length})</span>
                <span className="tabular-nums">
                  {formatCurrency(
                    order.subtotal ??
                      Math.max(0, order.total - (order.deliveryFee ?? 0)),
                  )}
                </span>
              </div>
              {Boolean(order.riderDiscount && order.riderDiscount > 0) && (
                <div className="flex items-center justify-between text-blue-600 font-bold">
                  <span>Beneficio Socio Mensajero (-10%)</span>
                  <span className="tabular-nums">
                    -{formatCurrency(order.riderDiscount ?? 0)}
                  </span>
                </div>
              )}
              {Boolean(order.couponDiscount && order.couponDiscount > 0) && (
                <div className="flex items-center justify-between text-emerald-600 font-bold">
                  <span>Cupón ({order.couponCode || 'PROMO'})</span>
                  <span className="tabular-nums">
                    -{formatCurrency(order.couponDiscount ?? 0)}
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between text-slate-500">
                <span>Costo de domicilio</span>
                {order.deliveryFee && order.deliveryFee > 0 ? (
                  <span className="font-semibold tabular-nums text-slate-800 dark:text-slate-200">
                    {formatCurrency(order.deliveryFee)}
                  </span>
                ) : (
                  <span className="text-xs font-bold text-emerald-600">
                    GRATIS
                  </span>
                )}
              </div>
              <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
                <span className="font-extrabold text-slate-900 dark:text-white">
                  Total de la Orden
                </span>
                <span className="font-heading text-xl font-extrabold text-orange-600 dark:text-orange-400">
                  {formatCurrency(order.total)}
                </span>
              </div>
            </div>

            {/* Payment & Cancellation Actions */}
            <div className="space-y-3">
              {canPay && (
                <>
                  <Button
                    variant="primary"
                    className="w-full"
                    isLoading={payMutation.isPending}
                    onClick={() => payMutation.mutate()}
                    leftIcon={<CreditCard className="w-4 h-4" />}
                  >
                    Pagar Ahora con MercadoPago
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className="w-full"
                    isLoading={switchToCashMutation.isPending}
                    onClick={() => switchToCashMutation.mutate()}
                    leftIcon={<Banknote className="w-4 h-4 text-emerald-600" />}
                  >
                    Cambiar a Efectivo Contraentrega
                  </Button>
                </>
              )}

              {order.status !== 'CANCELLED' && (
                <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Formato Factura
                    </span>
                    <div
                      role="radiogroup"
                      aria-label="Formato de impresión de factura"
                      className="inline-flex rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-0.5"
                    >
                      {INVOICE_FORMAT_OPTIONS.map((opt) => {
                        const active = invoiceFormat === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            role="radio"
                            aria-checked={active}
                            onClick={() => handleSelectInvoiceFormat(opt.value)}
                            className={cn(
                              'px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer',
                              active
                                ? 'bg-orange-600 text-white shadow-sm'
                                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white',
                            )}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      className="w-full"
                      onClick={handlePrintInvoice}
                      leftIcon={
                        <Printer className="w-4 h-4 text-slate-700 dark:text-slate-200" />
                      }
                    >
                      Imprimir
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      className="w-full"
                      isLoading={downloadPdfMutation.isPending}
                      onClick={() => downloadPdfMutation.mutate(invoiceFormat)}
                      leftIcon={<FileDown className="w-4 h-4 text-orange-600" />}
                    >
                      PDF{' '}
                      {invoiceFormat === 'pos80'
                        ? '80mm'
                        : invoiceFormat === 'pos58'
                          ? '58mm'
                          : 'Carta'}
                    </Button>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    className="w-full"
                    isLoading={sendInvoiceMutation.isPending}
                    onClick={() => sendInvoiceMutation.mutate()}
                    leftIcon={<Mail className="w-4 h-4 text-orange-600" />}
                  >
                    Enviar Factura por Correo
                  </Button>
                </div>
              )}

              {canCancel && (
                <Button
                  variant="danger"
                  size="sm"
                  className="w-full"
                  onClick={() => setIsCancelModalOpen(true)}
                  leftIcon={<XCircle className="w-4 h-4" />}
                >
                  Cancelar Pedido
                </Button>
              )}
            </div>
          </section>
        </div>
      </div>

      {/* Cancel Order Confirmation Modal */}
      <Modal
        isOpen={isCancelModalOpen}
        onClose={() => setIsCancelModalOpen(false)}
        title="¿Deseas cancelar este pedido?"
        description="Solo se pueden cancelar pedidos que aún se encuentran pendientes antes de ser despachados."
        size="sm"
      >
        <div className="space-y-5">
          <div className="rounded-2xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30 p-4 flex items-start gap-3 text-xs text-amber-800 dark:text-amber-300">
            <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <p>
              Esta acción cancelará la orden{' '}
              <strong>#{order._id.slice(-6).toUpperCase()}</strong> de forma
              permanente.
            </p>
          </div>

          <div className="flex items-center justify-end gap-2.5">
            <Button
              variant="ghost"
              onClick={() => setIsCancelModalOpen(false)}
            >
              No, conservar pedido
            </Button>
            <Button
              variant="danger"
              isLoading={cancelMutation.isPending}
              onClick={() => cancelMutation.mutate()}
            >
              Sí, cancelar pedido
            </Button>
          </div>
        </div>
      </Modal>

      {/* Product Review Modal */}
      {reviewTarget && (
        <ReviewFormModal
          isOpen={Boolean(reviewTarget)}
          onClose={() => setReviewTarget(null)}
          orderId={order._id}
          productId={reviewTarget.productId}
          productName={reviewTarget.productName}
          onReviewCreated={(prodId) =>
            setReviewedProductIds((prev) => [...prev, prodId])
          }
        />
      )}

      {/* Factura imprimible limpia (Carta / Tirilla Térmica POS 80mm / 58mm) */}
      <PrintableOrderInvoice order={order} format={invoiceFormat} />
    </div>
  );
}
