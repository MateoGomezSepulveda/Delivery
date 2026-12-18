import type { InvoicePrintFormat } from '@/api/endpoints/orders.api';
import type { Order } from '@/types/order.types';
import { formatCurrency, formatDateTime } from '@/utils/formatters';

interface PrintableOrderInvoiceProps {
  order: Order;
  format?: InvoicePrintFormat;
}

/**
 * Comprobante / factura optimizado para impresión física:
 * - 'letter': Hoja Carta formal para contabilidad / archivo.
 * - 'pos80' / 'pos58': Tirilla térmica POS en negro puro (1 columna, sin márgenes desperdiciados)
 *   para impresoras pequeñas de restaurante (Epson, SAT, Xprinter, DigitalPOS, portátiles 58mm).
 */
export function PrintableOrderInvoice({
  order,
  format = 'letter',
}: PrintableOrderInvoiceProps) {
  const invoiceNumber = `DP-${order._id.slice(-6).toUpperCase()}`;
  const isCash = order.paymentMethod === 'CASH_ON_DELIVERY';
  const isPaid = order.paymentStatus === 'PAID';
  const statusLabel = isPaid
    ? 'PAGADO'
    : isCash
      ? 'CONTRAENTREGA'
      : 'PENDIENTE DE PAGO';

  const customerObj =
    typeof order.userId === 'object' && order.userId !== null
      ? order.userId
      : null;

  const subtotal =
    order.subtotal ?? Math.max(0, order.total - (order.deliveryFee ?? 0));
  const formattedDate = formatDateTime(
    order.paidAt ?? order.createdAt ?? new Date().toISOString(),
  );

  if (format === 'pos80' || format === 'pos58') {
    const is58 = format === 'pos58';
    const pageRule = is58
      ? '@media print { @page { size: 58mm auto; margin: 2mm; } }'
      : '@media print { @page { size: 80mm auto; margin: 2mm; } }';

    return (
      <section
        aria-label={`Tirilla POS ${invoiceNumber}`}
        className={`printable-invoice hidden bg-white text-black font-sans ${
          is58 ? 'max-w-[54mm] text-[10px]' : 'max-w-[76mm] text-[11px]'
        } leading-snug`}
      >
        <style>{pageRule}</style>

        {/* Cabecera centrada */}
        <div className="text-center border-b-2 border-black pb-2 mb-2">
          <h1
            className={`font-extrabold tracking-tight text-black ${
              is58 ? 'text-base' : 'text-lg'
            }`}
          >
            DELIVERYPRO
          </h1>
          <p className="text-[9px] text-black">
            Quesos &amp; Charcutería
          </p>
          <p className="text-[9px] font-bold text-black">deliveryproo.com</p>
        </div>

        {/* Número, estado y fecha */}
        <div className="text-center border-b border-dashed border-black pb-2 mb-2 space-y-1">
          <p className="font-mono font-extrabold text-xs text-black">
            COMPROBANTE {invoiceNumber}
          </p>
          <span className="inline-block bg-black text-white font-extrabold px-2.5 py-0.5 text-[10px] tracking-wide">
            {statusLabel}
          </span>
          <p className="text-[9px] text-black">{formattedDate}</p>
        </div>

        {/* Datos cliente y pago */}
        <div className="border-b border-dashed border-black pb-2 mb-2 space-y-0.5 text-black">
          <p>
            <strong>Cliente:</strong>{' '}
            {customerObj?.name || 'Cliente DeliveryPro'}
          </p>
          {customerObj?.phone && (
            <p>
              <strong>Tel:</strong> {customerObj.phone}
            </p>
          )}
          <p>
            <strong>Dir:</strong> {order.address || 'Dirección registrada'}
          </p>
          <p>
            <strong>Pago:</strong>{' '}
            {isCash ? 'Efectivo Contraentrega' : 'MercadoPago'}
          </p>
          {order.paymentId && (
            <p>
              <strong>Ref MP:</strong>{' '}
              <span className="font-mono">{order.paymentId}</span>
            </p>
          )}
        </div>

        {/* Lista de productos (1 sola columna optimizada para papel angosto) */}
        <div className="border-b border-dashed border-black pb-2 mb-2">
          <div className="flex justify-between font-extrabold border-b border-black pb-1 mb-1.5 text-[10px]">
            <span>PRODUCTOS</span>
            <span>SUBTOTAL</span>
          </div>
          <div className="space-y-1.5">
            {order.items.map((item, idx) => (
              <div key={`${item.name}-${idx}`}>
                <p className="font-bold text-black">
                  {item.quantity}x {item.name}
                </p>
                <div className="flex justify-between pl-2 text-[10px] text-black">
                  <span>{formatCurrency(item.price)} c/u</span>
                  <span className="font-extrabold tabular-nums">
                    {formatCurrency(item.price * item.quantity)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Totales */}
        <div className="space-y-1 border-b border-dashed border-black pb-2 mb-2 text-black">
          <div className="flex justify-between">
            <span>Subtotal:</span>
            <span className="font-bold tabular-nums">
              {formatCurrency(subtotal)}
            </span>
          </div>
          {Boolean(order.riderDiscount && order.riderDiscount > 0) && (
            <div className="flex justify-between">
              <span>Desc. Mensajero:</span>
              <span className="font-bold tabular-nums">
                -{formatCurrency(order.riderDiscount ?? 0)}
              </span>
            </div>
          )}
          {Boolean(order.couponDiscount && order.couponDiscount > 0) && (
            <div className="flex justify-between">
              <span>Cupón ({order.couponCode || 'PROMO'}):</span>
              <span className="font-bold tabular-nums">
                -{formatCurrency(order.couponDiscount ?? 0)}
              </span>
            </div>
          )}
          <div className="flex justify-between">
            <span>Domicilio:</span>
            <span className="font-bold tabular-nums">
              {order.deliveryFee && order.deliveryFee > 0
                ? formatCurrency(order.deliveryFee)
                : 'GRATIS'}
            </span>
          </div>
          <div className="flex justify-between items-baseline border-t-2 border-black pt-1.5 mt-1">
            <span className="font-extrabold text-xs">
              {isPaid ? 'TOTAL PAGADO' : 'TOTAL A PAGAR'}
            </span>
            <span
              className={`font-extrabold tabular-nums ${
                is58 ? 'text-xs' : 'text-sm'
              }`}
            >
              {formatCurrency(order.total)} COP
            </span>
          </div>
          {isCash && order.cashAmountGiven && order.cashAmountGiven > 0 && (
            <div className="pt-1 space-y-0.5 text-[10px]">
              <div className="flex justify-between">
                <span>Efectivo recibido:</span>
                <span className="font-bold tabular-nums">
                  {formatCurrency(order.cashAmountGiven)}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Vueltas:</span>
                <span className="font-bold tabular-nums">
                  {order.changeDue && order.changeDue > 0
                    ? formatCurrency(order.changeDue)
                    : '$0 (Exacto)'}
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Control físico compacto + pie */}
        <div className="space-y-3 pt-1 text-[9px] text-black">
          <div>
            <p className="font-bold">Recibido por:</p>
            <div className="border-b border-black h-4" />
          </div>
          <div>
            <p className="font-bold">Firma y hora:</p>
            <div className="border-b border-black h-4" />
          </div>
          <div className="text-center pt-1 space-y-0.5">
            <p className="font-mono text-[8px]">ID: {order._id}</p>
            <p className="font-bold">Gracias por su compra en DeliveryPro</p>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section
      aria-label={`Factura imprimible ${invoiceNumber}`}
      className="printable-invoice hidden bg-white text-slate-900 font-sans"
    >
      {/* Franja superior */}
      <div className="h-2 w-full bg-orange-600 rounded-sm mb-6" />

      {/* Cabecera */}
      <div className="flex items-start justify-between gap-6 border-b border-slate-200 pb-5 mb-5">
        <div>
          <h1 className="font-heading text-3xl font-extrabold tracking-tight text-slate-900">
            DeliveryPro
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Quesos &amp; Charcutería
          </p>
          <p className="text-xs font-semibold text-orange-600 mt-1">
            deliveryproo.com
          </p>
        </div>

        <div className="text-right">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Factura / Comprobante de Compra
          </p>
          <p className="font-mono text-2xl font-extrabold text-slate-900 mt-0.5">
            {invoiceNumber}
          </p>
          <span
            className={`inline-block mt-1.5 rounded-full px-3 py-0.5 text-[11px] font-extrabold ${
              isPaid
                ? 'bg-emerald-100 text-emerald-800'
                : 'bg-amber-100 text-amber-800'
            }`}
          >
            {statusLabel}
          </span>
          <p className="text-xs text-slate-500 mt-1.5">
            Fecha: {formattedDate}
          </p>
        </div>
      </div>

      {/* Datos comprador & pago */}
      <div className="grid grid-cols-2 gap-4 mb-6">
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs space-y-1">
          <p className="text-[10px] font-extrabold uppercase tracking-wider text-orange-600 mb-1.5">
            Datos del Comprador
          </p>
          <p>
            <strong>Cliente:</strong>{' '}
            {customerObj?.name || 'Cliente DeliveryPro'}
          </p>
          {customerObj?.email && (
            <p>
              <strong>Correo:</strong> {customerObj.email}
            </p>
          )}
          {customerObj?.phone && (
            <p>
              <strong>Teléfono:</strong> {customerObj.phone}
            </p>
          )}
          <p>
            <strong>Dirección de entrega:</strong>{' '}
            {order.address || 'Dirección registrada'}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs space-y-1">
          <p className="text-[10px] font-extrabold uppercase tracking-wider text-orange-600 mb-1.5">
            Detalle del Pago
          </p>
          <p>
            <strong>Método:</strong>{' '}
            {isCash ? 'Efectivo Contraentrega' : 'MercadoPago (Pago en línea)'}
          </p>
          <p>
            <strong>Estado:</strong>{' '}
            {isPaid
              ? 'Pago confirmado'
              : isCash
                ? 'Pago al recibir'
                : 'Pendiente'}
          </p>
          {order.paymentId && (
            <p>
              <strong>Ref. MercadoPago:</strong>{' '}
              <span className="font-mono">{order.paymentId}</span>
            </p>
          )}
          {isCash && order.cashAmountGiven && order.cashAmountGiven > 0 && (
            <p>
              <strong>Efectivo:</strong> {formatCurrency(order.cashAmountGiven)}
              {order.changeDue && order.changeDue > 0
                ? ` (Vueltas: ${formatCurrency(order.changeDue)})`
                : ' (Pago exacto)'}
            </p>
          )}
          <p>
            <strong>ID Orden:</strong>{' '}
            <span className="font-mono text-[11px]">{order._id}</span>
          </p>
        </div>
      </div>

      {/* Tabla de productos */}
      <table className="w-full border-collapse text-xs mb-6">
        <thead>
          <tr className="bg-slate-100 border-b-2 border-slate-300 text-[11px] uppercase tracking-wider text-slate-600">
            <th className="py-2.5 px-3 text-left font-bold">Producto</th>
            <th className="py-2.5 px-3 text-center font-bold w-16">Cant.</th>
            <th className="py-2.5 px-3 text-right font-bold w-28">
              V. Unitario
            </th>
            <th className="py-2.5 px-3 text-right font-bold w-28">Subtotal</th>
          </tr>
        </thead>
        <tbody>
          {order.items.map((item, idx) => (
            <tr
              key={`${item.name}-${idx}`}
              className={`border-b border-slate-200 ${idx % 2 === 1 ? 'bg-slate-50/70' : ''}`}
            >
              <td className="py-2.5 px-3 font-semibold text-slate-900">
                {item.name}
              </td>
              <td className="py-2.5 px-3 text-center text-slate-700 tabular-nums">
                {item.quantity}
              </td>
              <td className="py-2.5 px-3 text-right text-slate-700 tabular-nums">
                {formatCurrency(item.price)}
              </td>
              <td className="py-2.5 px-3 text-right font-bold text-slate-900 tabular-nums">
                {formatCurrency(item.price * item.quantity)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {/* Totales */}
      <div className="flex justify-end mb-8">
        <div className="w-72 rounded-xl border border-slate-200 p-4 text-xs space-y-2">
          <div className="flex justify-between text-slate-600">
            <span>Subtotal productos</span>
            <span className="font-semibold text-slate-900 tabular-nums">
              {formatCurrency(subtotal)}
            </span>
          </div>
          {Boolean(order.riderDiscount && order.riderDiscount > 0) && (
            <div className="flex justify-between text-blue-700 font-semibold">
              <span>Beneficio Mensajero (-10%)</span>
              <span className="tabular-nums">
                -{formatCurrency(order.riderDiscount ?? 0)}
              </span>
            </div>
          )}
          {Boolean(order.couponDiscount && order.couponDiscount > 0) && (
            <div className="flex justify-between text-emerald-700 font-semibold">
              <span>Cupón ({order.couponCode || 'PROMO'})</span>
              <span className="tabular-nums">
                -{formatCurrency(order.couponDiscount ?? 0)}
              </span>
            </div>
          )}
          <div className="flex justify-between text-slate-600">
            <span>Costo de domicilio</span>
            <span className="font-semibold text-slate-900 tabular-nums">
              {order.deliveryFee && order.deliveryFee > 0
                ? formatCurrency(order.deliveryFee)
                : 'GRATIS'}
            </span>
          </div>
          <div className="flex justify-between items-baseline border-t-2 border-slate-200 pt-2.5">
            <span className="text-sm font-extrabold text-slate-900">
              {isPaid ? 'TOTAL PAGADO' : 'TOTAL A PAGAR'}
            </span>
            <span className="text-base font-extrabold text-orange-600 tabular-nums">
              {formatCurrency(order.total)} COP
            </span>
          </div>
        </div>
      </div>

      {/* Control de recepción física */}
      <div className="border-t border-slate-300 pt-4 mt-6">
        <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-7">
          Control de recepción física (Restaurantes / Comercios)
        </p>
        <div className="grid grid-cols-2 gap-8 text-[11px] text-slate-500">
          <div>
            <div className="border-b border-slate-400 mb-1.5 h-4" />
            <span>Nombre y firma de quien recibe</span>
          </div>
          <div>
            <div className="border-b border-slate-400 mb-1.5 h-4" />
            <span>Fecha y hora de recepción</span>
          </div>
        </div>
        <p className="text-center text-[10px] text-slate-400 mt-6">
          Comprobante comercial emitido por DeliveryPro · {invoiceNumber} · ID:{' '}
          {order._id}
        </p>
      </div>
    </section>
  );
}
