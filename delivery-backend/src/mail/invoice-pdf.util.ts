import * as crypto from 'crypto';
import {
  PDFDocument,
  StandardFonts,
  rgb,
  type PDFFont,
  type PDFPage,
  type RGB,
} from 'pdf-lib';

export type InvoicePdfFormat = 'letter' | 'pos80' | 'pos58';

export interface InvoicePdfItem {
  name: string;
  quantity: number;
  price: number;
}

export interface InvoicePdfPayload {
  to: string;
  customerName?: string;
  customerPhone?: string;
  orderId: string;
  items: InvoicePdfItem[];
  subtotal: number;
  riderDiscount?: number;
  couponCode?: string | null;
  couponDiscount?: number;
  deliveryFee?: number;
  total: number;
  address: string;
  paymentMethod?: string;
  paymentStatus?: string;
  paymentId?: string;
  cashAmountGiven?: number | null;
  changeDue?: number;
  createdAt?: Date | string | null;
  paidAt?: Date | string | null;
}

const PAGE_WIDTH = 612; // Letter (8.5in)
const PAGE_HEIGHT = 792; // Letter (11in)
const MARGIN_X = 42;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN_X * 2; // 528pt

const POS80_WIDTH = 226.77; // 80mm en puntos PDF (80 / 25.4 * 72)
const POS58_WIDTH = 164.41; // 58mm en puntos PDF (58 / 25.4 * 72)

const COLORS = {
  black: rgb(0, 0, 0),
  white: rgb(1, 1, 1),
  brand: rgb(0.918, 0.345, 0.047), // #EA580C
  slate900: rgb(0.059, 0.09, 0.165), // #0F172A
  slate800: rgb(0.118, 0.161, 0.231), // #1E293B
  slate700: rgb(0.2, 0.255, 0.333), // #334155
  slate600: rgb(0.278, 0.333, 0.412), // #475569
  slate500: rgb(0.392, 0.455, 0.545), // #64748B
  slate400: rgb(0.58, 0.639, 0.722), // #94A3B8
  slate300: rgb(0.796, 0.835, 0.882), // #CBD5E1
  slate200: rgb(0.886, 0.91, 0.941), // #E2E8F0
  slate100: rgb(0.945, 0.961, 0.976), // #F1F5F9
  slate50: rgb(0.973, 0.98, 0.988), // #F8FAFC
  blue600: rgb(0.145, 0.388, 0.922), // #2563EB
  green700: rgb(0.086, 0.396, 0.204), // #166534
  green600: rgb(0.086, 0.639, 0.29), // #16A34A
  green100: rgb(0.863, 0.988, 0.906), // #DCFCE7
  amber800: rgb(0.573, 0.251, 0.055), // #92400E
  amber100: rgb(0.996, 0.953, 0.78), // #FEF3C7
};

export function normalizeInvoiceFormat(raw?: string): InvoicePdfFormat {
  const value = (raw || '').trim().toLowerCase();
  if (value === 'pos' || value === 'pos80' || value === '80mm') {
    return 'pos80';
  }
  if (value === 'pos58' || value === '58mm') {
    return 'pos58';
  }
  return 'letter';
}

export function buildInvoiceNumber(orderId: string): string {
  const shortId = (orderId || '000000').slice(-6).toUpperCase();
  return `DP-${shortId}`;
}

export function buildInvoiceFilename(
  orderId: string,
  format: InvoicePdfFormat = 'letter',
): string {
  const code = buildInvoiceNumber(orderId);
  if (format === 'pos80') return `Tirilla-POS-80mm-${code}.pdf`;
  if (format === 'pos58') return `Tirilla-POS-58mm-${code}.pdf`;
  return `Factura-${code}.pdf`;
}

/**
 * Limpia caracteres fuera de WinAnsi (ej. emojis en nombres/direcciones)
 * para garantizar que StandardFonts de pdf-lib nunca fallen al codificar.
 */
function sanitizePdfText(raw: string): string {
  return (raw || '')
    .replace(/\s+/g, ' ')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '')
    .trim();
}

function formatCopPdf(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  return `$${safe.toLocaleString('es-CO')}`;
}

function formatDateBogotaPdf(raw?: Date | string | null): string {
  const date = raw ? new Date(raw) : new Date();
  if (Number.isNaN(date.getTime())) {
    return new Date().toISOString().slice(0, 10);
  }
  try {
    return sanitizePdfText(
      new Intl.DateTimeFormat('es-CO', {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone: 'America/Bogota',
      }).format(date),
    );
  } catch {
    return date.toISOString();
  }
}

function wrapText(
  rawText: string,
  font: PDFFont,
  fontSize: number,
  maxWidth: number,
): string[] {
  const text = sanitizePdfText(rawText);
  if (!text) return [''];
  const words = text.split(' ');
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      if (font.widthOfTextAtSize(word, fontSize) > maxWidth) {
        let chunk = '';
        for (const ch of word) {
          if (font.widthOfTextAtSize(chunk + ch, fontSize) <= maxWidth) {
            chunk += ch;
          } else {
            if (chunk) lines.push(chunk);
            chunk = ch;
          }
        }
        current = chunk;
      } else {
        current = word;
      }
    }
  }
  if (current) lines.push(current);
  return lines.length ? lines : [''];
}

export function signInvoicePdfParams(
  orderId: string,
  secret: string,
  ttlSeconds = 60 * 60 * 24 * 30,
): { exp: string; sig: string } {
  const exp = String(Math.floor(Date.now() / 1000) + ttlSeconds);
  const sig = crypto
    .createHmac('sha256', secret)
    .update(`invoice-pdf:${orderId}:${exp}`)
    .digest('hex');
  return { exp, sig };
}

export function verifyInvoicePdfSignature(
  orderId: string,
  exp: string | undefined,
  sig: string | undefined,
  secret: string | undefined,
): boolean {
  if (!orderId || !exp || !sig || !secret) return false;
  const expNum = Number(exp);
  if (!Number.isFinite(expNum) || expNum < Math.floor(Date.now() / 1000)) {
    return false;
  }
  const expected = crypto
    .createHmac('sha256', secret)
    .update(`invoice-pdf:${orderId}:${exp}`)
    .digest('hex');

  const sigBuf = Buffer.from(sig, 'utf8');
  const expBuf = Buffer.from(expected, 'utf8');
  if (sigBuf.length !== expBuf.length) return false;

  return crypto.timingSafeEqual(sigBuf, expBuf);
}

/**
 * Genera una tirilla térmica POS (80mm o 58mm) en negro puro de alto contraste
 * y longitud continua exacta para impresoras pequeñas de restaurante (Epson, SAT, Xprinter, etc.).
 */
async function generateThermalReceiptPdf(
  data: InvoicePdfPayload,
  format: 'pos80' | 'pos58',
): Promise<Buffer> {
  const is58 = format === 'pos58';
  const pageWidth = is58 ? POS58_WIDTH : POS80_WIDTH;
  const marginX = is58 ? 7 : 9;
  const usableW = pageWidth - marginX * 2;

  const titleSize = is58 ? 13 : 15;
  const subSize = is58 ? 7.5 : 8.5;
  const bodySize = is58 ? 7.8 : 8.8;
  const totalSize = is58 ? 10.5 : 12;
  const lineH = is58 ? 10.5 : 12;

  const pdfDoc = await PDFDocument.create();
  const invoiceNumber = buildInvoiceNumber(data.orderId);
  pdfDoc.setTitle(`Tirilla POS ${invoiceNumber} - DeliveryPro`);
  pdfDoc.setAuthor('DeliveryPro');
  pdfDoc.setSubject(`Tirilla térmica de pedido #${data.orderId}`);

  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const isCash = data.paymentMethod === 'CASH_ON_DELIVERY';
  const isPaid = data.paymentStatus === 'PAID';
  const statusLabel = isPaid
    ? 'PAGADO'
    : isCash
      ? 'CONTRAENTREGA'
      : 'PENDIENTE DE PAGO';
  const paymentMethodLabel = isCash
    ? 'Efectivo Contraentrega'
    : 'MercadoPago (En linea)';
  const issueDate = formatDateBogotaPdf(data.paidAt ?? data.createdAt);

  // Preparar líneas envueltas ANTES de crear la página para calcular altura continua exacta
  const metaLines: string[] = [
    ...wrapText(
      `Cliente: ${data.customerName?.trim() || 'Cliente DeliveryPro'}`,
      fontRegular,
      bodySize,
      usableW,
    ),
    ...(data.customerPhone?.trim()
      ? wrapText(
          `Tel: ${data.customerPhone.trim()}`,
          fontRegular,
          bodySize,
          usableW,
        )
      : []),
    ...wrapText(
      `Dir: ${data.address || 'Direccion registrada'}`,
      fontRegular,
      bodySize,
      usableW,
    ),
    ...wrapText(`Pago: ${paymentMethodLabel}`, fontRegular, bodySize, usableW),
    ...(data.paymentId
      ? wrapText(`Ref MP: ${data.paymentId}`, fontRegular, bodySize, usableW)
      : []),
  ];

  const safeItems = data.items?.length ? data.items : [];
  const preparedItems = safeItems.map((item) => ({
    nameLines: wrapText(
      `${item.quantity}x ${item.name?.trim() || 'Producto'}`,
      fontBold,
      bodySize,
      usableW,
    ),
    unitText: `${formatCopPdf(item.price)} c/u`,
    totalText: formatCopPdf(item.price * item.quantity),
  }));

  const subtotal = Math.max(0, Math.round(data.subtotal || 0));
  const riderDiscount = Math.max(0, Math.round(data.riderDiscount || 0));
  const couponDiscount = Math.max(0, Math.round(data.couponDiscount || 0));
  const deliveryFee = Math.max(0, Math.round(data.deliveryFee || 0));
  const total = Math.max(0, Math.round(data.total || 0));

  const totalsRows: Array<{ label: string; value: string }> = [
    { label: 'Subtotal:', value: formatCopPdf(subtotal) },
    ...(riderDiscount > 0
      ? [
          {
            label: 'Desc. Mensajero:',
            value: `-${formatCopPdf(riderDiscount)}`,
          },
        ]
      : []),
    ...(couponDiscount > 0
      ? [
          {
            label: `Cupon (${data.couponCode || 'PROMO'}):`,
            value: `-${formatCopPdf(couponDiscount)}`,
          },
        ]
      : []),
    {
      label: 'Domicilio:',
      value: deliveryFee > 0 ? formatCopPdf(deliveryFee) : 'GRATIS',
    },
  ];

  const hasCashBreakdown =
    isCash && Boolean(data.cashAmountGiven && data.cashAmountGiven > 0);

  // Calcular altura exacta del ticket
  let estimatedHeight = 14; // top padding
  estimatedHeight += titleSize + 4; // DELIVERYPRO
  estimatedHeight += subSize + 3; // subtítulo
  estimatedHeight += subSize + 8; // web + divider
  estimatedHeight += (bodySize + 3) * 2 + 24; // #DP + badge + fecha
  estimatedHeight += 10; // divider
  estimatedHeight += metaLines.length * lineH + 10; // datos cliente + divider
  estimatedHeight += lineH + 6; // encabezado PRODUCTOS
  for (const it of preparedItems) {
    estimatedHeight += it.nameLines.length * lineH + lineH + 4;
  }
  estimatedHeight += 10; // divider
  estimatedHeight += totalsRows.length * lineH + 8;
  estimatedHeight += totalSize + 12; // TOTAL grande
  if (hasCashBreakdown) {
    estimatedHeight += lineH * 2 + 6;
  }
  estimatedHeight += 10; // divider
  estimatedHeight += lineH * 4 + 26; // bloque recibido por + pie + margen de corte

  const pageHeight = Math.max(240, Math.ceil(estimatedHeight));
  const page = pdfDoc.addPage([pageWidth, pageHeight]);

  const yFromTop = (topOffset: number) => pageHeight - topOffset;

  const drawCenter = (
    text: string,
    topY: number,
    font: PDFFont,
    size: number,
    color: RGB = COLORS.black,
  ) => {
    const safe = sanitizePdfText(text);
    const w = font.widthOfTextAtSize(safe, size);
    page.drawText(safe, {
      x: Math.max(marginX, (pageWidth - w) / 2),
      y: yFromTop(topY + size * 0.85),
      font,
      size,
      color,
    });
  };

  const drawLeft = (
    text: string,
    topY: number,
    font: PDFFont,
    size: number,
    indent = 0,
  ) => {
    page.drawText(sanitizePdfText(text), {
      x: marginX + indent,
      y: yFromTop(topY + size * 0.85),
      font,
      size,
      color: COLORS.black,
    });
  };

  const drawRight = (
    text: string,
    topY: number,
    font: PDFFont,
    size: number,
  ) => {
    const safe = sanitizePdfText(text);
    const w = font.widthOfTextAtSize(safe, size);
    page.drawText(safe, {
      x: pageWidth - marginX - w,
      y: yFromTop(topY + size * 0.85),
      font,
      size,
      color: COLORS.black,
    });
  };

  const drawDashedRule = (topY: number) => {
    const y = yFromTop(topY);
    const dashLen = 3;
    const gapLen = 2.5;
    for (let x = marginX; x < pageWidth - marginX; x += dashLen + gapLen) {
      page.drawLine({
        start: { x, y },
        end: { x: Math.min(x + dashLen, pageWidth - marginX), y },
        thickness: 0.7,
        color: COLORS.black,
      });
    }
  };

  const drawSolidRule = (topY: number, thickness = 1.2) => {
    const y = yFromTop(topY);
    page.drawLine({
      start: { x: marginX, y },
      end: { x: pageWidth - marginX, y },
      thickness,
      color: COLORS.black,
    });
  };

  let y = 12;

  // ── Encabezado centrado ──
  drawCenter('DELIVERYPRO', y, fontBold, titleSize);
  y += titleSize + 3;
  drawCenter('Quesos & Charcuteria', y, fontRegular, subSize);
  y += subSize + 3;
  drawCenter('deliveryproo.com', y, fontBold, subSize);
  y += subSize + 6;
  drawSolidRule(y, 1.3);
  y += 6;

  drawCenter(`COMPROBANTE ${invoiceNumber}`, y, fontBold, bodySize + 1.2);
  y += bodySize + 5;

  // Etiqueta invertida (fondo negro, letra blanca: máxima nitidez en térmica)
  const badgeW = Math.min(
    usableW,
    fontBold.widthOfTextAtSize(statusLabel, bodySize) + 18,
  );
  const badgeH = 15;
  page.drawRectangle({
    x: (pageWidth - badgeW) / 2,
    y: yFromTop(y + badgeH),
    width: badgeW,
    height: badgeH,
    color: COLORS.black,
  });
  drawCenter(statusLabel, y + 3.5, fontBold, bodySize, COLORS.white);
  y += badgeH + 5;

  drawCenter(issueDate, y, fontRegular, subSize);
  y += subSize + 6;
  drawDashedRule(y);
  y += 6;

  // ── Datos del cliente / pago ──
  for (const line of metaLines) {
    drawLeft(line, y, fontRegular, bodySize);
    y += lineH;
  }
  y += 3;
  drawDashedRule(y);
  y += 6;

  // ── Encabezado productos ──
  drawLeft('PRODUCTOS', y, fontBold, bodySize);
  drawRight('SUBTOTAL', y, fontBold, bodySize);
  y += lineH + 2;
  drawSolidRule(y - 2, 0.7);
  y += 2;

  for (const item of preparedItems) {
    for (const line of item.nameLines) {
      drawLeft(line, y, fontBold, bodySize);
      y += lineH;
    }
    drawLeft(item.unitText, y, fontRegular, subSize, 6);
    drawRight(item.totalText, y, fontBold, bodySize);
    y += lineH + 3;
  }

  drawDashedRule(y);
  y += 6;

  // ── Totales ──
  for (const row of totalsRows) {
    drawLeft(row.label, y, fontRegular, bodySize);
    drawRight(row.value, y, fontBold, bodySize);
    y += lineH;
  }

  y += 2;
  drawSolidRule(y, 1.3);
  y += 6;

  drawLeft(
    isPaid ? 'TOTAL PAGADO' : 'TOTAL A PAGAR',
    y + 1,
    fontBold,
    bodySize + 0.5,
  );
  drawRight(`${formatCopPdf(total)} COP`, y, fontBold, totalSize);
  y += totalSize + 6;

  if (hasCashBreakdown) {
    drawLeft('Efectivo recibido:', y, fontRegular, bodySize);
    drawRight(formatCopPdf(data.cashAmountGiven ?? 0), y, fontBold, bodySize);
    y += lineH;
    drawLeft('Vueltas:', y, fontRegular, bodySize);
    drawRight(
      data.changeDue && data.changeDue > 0
        ? formatCopPdf(data.changeDue)
        : '$0 (Exacto)',
      y,
      fontBold,
      bodySize,
    );
    y += lineH + 3;
  }

  drawDashedRule(y);
  y += 8;

  // ── Control de recepción física compacto ──
  drawLeft('Recibido por:', y, fontBold, subSize);
  y += lineH + 4;
  drawSolidRule(y, 0.6);
  y += 6;
  drawLeft('Firma y hora:', y, fontBold, subSize);
  y += lineH + 4;
  drawSolidRule(y, 0.6);
  y += 9;

  drawCenter(`Orden ID: ${data.orderId}`, y, fontRegular, subSize - 0.8);
  y += subSize + 3;
  drawCenter('Gracias por su compra en DeliveryPro', y, fontBold, subSize);

  const bytes = await pdfDoc.save();
  return Buffer.from(bytes);
}

/**
 * Genera una factura / comprobante comercial en PDF listo para impresión física:
 * - 'letter': Tamaño Carta (contabilidad / impresoras de oficina)
 * - 'pos80': Tirilla térmica POS 80mm (impresoras estándar de restaurante)
 * - 'pos58': Tirilla térmica POS 58mm (impresoras portátiles / mini POS)
 */
export async function generateOrderInvoicePdf(
  data: InvoicePdfPayload,
  format: InvoicePdfFormat = 'letter',
): Promise<Buffer> {
  if (format === 'pos80' || format === 'pos58') {
    return generateThermalReceiptPdf(data, format);
  }

  const pdfDoc = await PDFDocument.create();
  const invoiceNumber = buildInvoiceNumber(data.orderId);
  pdfDoc.setTitle(`Factura ${invoiceNumber} - DeliveryPro`);
  pdfDoc.setAuthor('DeliveryPro');
  pdfDoc.setSubject(`Comprobante comercial de pedido #${data.orderId}`);

  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const createPage = () => {
    const p = pdfDoc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    // Franja superior de marca
    p.drawRectangle({
      x: 0,
      y: PAGE_HEIGHT - 8,
      width: PAGE_WIDTH,
      height: 8,
      color: COLORS.brand,
    });
    return p;
  };

  let page: PDFPage = createPage();
  const yFromTop = (topOffset: number) => PAGE_HEIGHT - topOffset;

  const drawTextLeft = (
    p: PDFPage,
    text: string,
    x: number,
    topY: number,
    font: PDFFont,
    size: number,
    color: RGB,
  ) => {
    p.drawText(sanitizePdfText(text), {
      x,
      y: yFromTop(topY + size * 0.85),
      font,
      size,
      color,
    });
  };

  const drawTextRight = (
    p: PDFPage,
    text: string,
    rightX: number,
    topY: number,
    font: PDFFont,
    size: number,
    color: RGB,
  ) => {
    const safe = sanitizePdfText(text);
    const w = font.widthOfTextAtSize(safe, size);
    p.drawText(safe, {
      x: rightX - w,
      y: yFromTop(topY + size * 0.85),
      font,
      size,
      color,
    });
  };

  const drawTextCenter = (
    p: PDFPage,
    text: string,
    centerX: number,
    topY: number,
    font: PDFFont,
    size: number,
    color: RGB,
  ) => {
    const safe = sanitizePdfText(text);
    const w = font.widthOfTextAtSize(safe, size);
    p.drawText(safe, {
      x: centerX - w / 2,
      y: yFromTop(topY + size * 0.85),
      font,
      size,
      color,
    });
  };

  const drawHLine = (
    p: PDFPage,
    x1: number,
    x2: number,
    topY: number,
    color: RGB,
    thickness = 0.75,
  ) => {
    p.drawLine({
      start: { x: x1, y: yFromTop(topY) },
      end: { x: x2, y: yFromTop(topY) },
      thickness,
      color,
    });
  };

  const drawRectFromTop = (
    p: PDFPage,
    x: number,
    topY: number,
    w: number,
    h: number,
    options: { fill?: RGB; borderColor?: RGB; borderWidth?: number },
  ) => {
    p.drawRectangle({
      x,
      y: yFromTop(topY + h),
      width: w,
      height: h,
      color: options.fill,
      borderColor: options.borderColor,
      borderWidth: options.borderWidth,
    });
  };

  const left = MARGIN_X;
  const right = PAGE_WIDTH - MARGIN_X;

  const isCash = data.paymentMethod === 'CASH_ON_DELIVERY';
  const isPaid = data.paymentStatus === 'PAID';
  const statusLabel = isPaid
    ? 'PAGADO'
    : isCash
      ? 'CONTRAENTREGA'
      : 'PENDIENTE DE PAGO';
  const statusBg = isPaid ? COLORS.green100 : COLORS.amber100;
  const statusText = isPaid ? COLORS.green700 : COLORS.amber800;
  const paymentMethodLabel = isCash
    ? 'Efectivo Contraentrega'
    : 'MercadoPago (Pago en línea)';
  const issueDate = formatDateBogotaPdf(data.paidAt ?? data.createdAt);

  // ── Cabecera ──
  const headerTop = 28;
  drawTextLeft(
    page,
    'DeliveryPro',
    left,
    headerTop,
    fontBold,
    22,
    COLORS.slate900,
  );
  drawTextLeft(
    page,
    'Quesos & Charcutería',
    left,
    headerTop + 26,
    fontRegular,
    9.5,
    COLORS.slate500,
  );
  drawTextLeft(
    page,
    'deliveryproo.com',
    left,
    headerTop + 40,
    fontBold,
    9,
    COLORS.brand,
  );

  drawTextRight(
    page,
    'FACTURA / COMPROBANTE DE COMPRA',
    right,
    headerTop,
    fontBold,
    8.5,
    COLORS.slate500,
  );
  drawTextRight(
    page,
    invoiceNumber,
    right,
    headerTop + 13,
    fontBold,
    17,
    COLORS.slate900,
  );

  const pillW = Math.max(96, fontBold.widthOfTextAtSize(statusLabel, 8.5) + 22);
  const pillX = right - pillW;
  const pillTop = headerTop + 36;
  drawRectFromTop(page, pillX, pillTop, pillW, 18, { fill: statusBg });
  drawTextCenter(
    page,
    statusLabel,
    pillX + pillW / 2,
    pillTop + 5,
    fontBold,
    8.5,
    statusText,
  );

  drawTextRight(
    page,
    `Fecha: ${issueDate}`,
    right,
    headerTop + 59,
    fontRegular,
    8.5,
    COLORS.slate600,
  );

  let cursorY = headerTop + 82;
  drawHLine(page, left, right, cursorY, COLORS.slate200, 1);
  cursorY += 14;

  // ── Tarjetas de Comprador & Detalle del Pago ──
  const colGap = 14;
  const colW = (CONTENT_WIDTH - colGap) / 2;
  const leftColX = left;
  const rightColX = left + colW + colGap;

  const customerRaw: string[] = [
    `Cliente: ${data.customerName?.trim() || 'Cliente DeliveryPro'}`,
    `Correo: ${data.to}`,
  ];
  if (data.customerPhone?.trim()) {
    customerRaw.push(`Teléfono: ${data.customerPhone.trim()}`);
  }
  customerRaw.push(`Entrega: ${data.address || 'Dirección registrada'}`);

  const paymentRaw: string[] = [
    `Método: ${paymentMethodLabel}`,
    `Estado: ${isPaid ? 'Pago confirmado' : isCash ? 'Pago al recibir' : 'Pendiente'}`,
  ];
  if (data.paymentId) {
    paymentRaw.push(`Ref. MercadoPago: ${data.paymentId}`);
  }
  if (isCash && data.cashAmountGiven && data.cashAmountGiven > 0) {
    const vueltas =
      data.changeDue && data.changeDue > 0
        ? ` (Vueltas: ${formatCopPdf(data.changeDue)})`
        : ' (Pago exacto)';
    paymentRaw.push(
      `Efectivo: ${formatCopPdf(data.cashAmountGiven)}${vueltas}`,
    );
  }
  paymentRaw.push(`ID Orden: ${data.orderId}`);

  const cardTextW = colW - 22;
  const leftLines = customerRaw.flatMap((line) =>
    wrapText(line, fontRegular, 9, cardTextW),
  );
  const rightLines = paymentRaw.flatMap((line) =>
    wrapText(line, fontRegular, 9, cardTextW),
  );
  const lineStep = 13;
  const boxH = Math.max(leftLines.length, rightLines.length) * lineStep + 34;

  drawRectFromTop(page, leftColX, cursorY, colW, boxH, {
    fill: COLORS.slate50,
    borderColor: COLORS.slate200,
    borderWidth: 1,
  });
  drawRectFromTop(page, rightColX, cursorY, colW, boxH, {
    fill: COLORS.slate50,
    borderColor: COLORS.slate200,
    borderWidth: 1,
  });

  drawTextLeft(
    page,
    'DATOS DEL COMPRADOR',
    leftColX + 11,
    cursorY + 10,
    fontBold,
    8,
    COLORS.brand,
  );
  drawTextLeft(
    page,
    'DETALLE DEL PAGO',
    rightColX + 11,
    cursorY + 10,
    fontBold,
    8,
    COLORS.brand,
  );

  leftLines.forEach((line, i) => {
    drawTextLeft(
      page,
      line,
      leftColX + 11,
      cursorY + 25 + i * lineStep,
      fontRegular,
      9,
      COLORS.slate800,
    );
  });
  rightLines.forEach((line, i) => {
    drawTextLeft(
      page,
      line,
      rightColX + 11,
      cursorY + 25 + i * lineStep,
      fontRegular,
      9,
      COLORS.slate800,
    );
  });

  cursorY += boxH + 18;

  // ── Tabla de Productos ──
  const colNameX = left + 8;
  const colNameW = 264;
  const colQtyCenter = left + 301;
  const colUnitRight = left + 422;
  const colSubRight = right - 8;

  const drawTableHeader = (p: PDFPage, topY: number) => {
    drawRectFromTop(p, left, topY, CONTENT_WIDTH, 24, {
      fill: COLORS.slate100,
    });
    drawHLine(p, left, right, topY + 24, COLORS.slate300, 1);

    drawTextLeft(
      p,
      'PRODUCTO',
      colNameX,
      topY + 8,
      fontBold,
      8.5,
      COLORS.slate700,
    );
    drawTextCenter(
      p,
      'CANT.',
      colQtyCenter,
      topY + 8,
      fontBold,
      8.5,
      COLORS.slate700,
    );
    drawTextRight(
      p,
      'V. UNITARIO',
      colUnitRight,
      topY + 8,
      fontBold,
      8.5,
      COLORS.slate700,
    );
    drawTextRight(
      p,
      'SUBTOTAL',
      colSubRight,
      topY + 8,
      fontBold,
      8.5,
      COLORS.slate700,
    );
    return topY + 24;
  };

  cursorY = drawTableHeader(page, cursorY);

  const safeItems = data.items?.length ? data.items : [];
  safeItems.forEach((item, idx) => {
    const nameLines = wrapText(
      item.name?.trim() || 'Producto',
      fontBold,
      9.5,
      colNameW,
    );
    const rowH = Math.max(24, nameLines.length * 13 + 10);

    if (cursorY + rowH > 685) {
      page = createPage();
      cursorY = drawTableHeader(page, 28);
    }

    if (idx % 2 === 1) {
      drawRectFromTop(page, left, cursorY, CONTENT_WIDTH, rowH, {
        fill: COLORS.slate50,
      });
    }

    nameLines.forEach((line, lineIdx) => {
      drawTextLeft(
        page,
        line,
        colNameX,
        cursorY + 7 + lineIdx * 13,
        fontBold,
        9.5,
        COLORS.slate900,
      );
    });

    const lineTotal = item.price * item.quantity;
    drawTextCenter(
      page,
      String(item.quantity),
      colQtyCenter,
      cursorY + 7,
      fontRegular,
      9.5,
      COLORS.slate700,
    );
    drawTextRight(
      page,
      formatCopPdf(item.price),
      colUnitRight,
      cursorY + 7,
      fontRegular,
      9.5,
      COLORS.slate700,
    );
    drawTextRight(
      page,
      formatCopPdf(lineTotal),
      colSubRight,
      cursorY + 7,
      fontBold,
      9.5,
      COLORS.slate900,
    );

    cursorY += rowH;
    drawHLine(page, left, right, cursorY, COLORS.slate200, 0.5);
  });

  cursorY += 16;

  // ── Resumen Financiero ──
  const subtotal = Math.max(0, Math.round(data.subtotal || 0));
  const riderDiscount = Math.max(0, Math.round(data.riderDiscount || 0));
  const couponDiscount = Math.max(0, Math.round(data.couponDiscount || 0));
  const deliveryFee = Math.max(0, Math.round(data.deliveryFee || 0));
  const total = Math.max(0, Math.round(data.total || 0));

  if (cursorY + 195 > 755) {
    page = createPage();
    cursorY = 32;
  }

  const summaryRows: Array<{ label: string; value: string; color: RGB }> = [
    {
      label: 'Subtotal productos',
      value: formatCopPdf(subtotal),
      color: COLORS.slate700,
    },
  ];
  if (riderDiscount > 0) {
    summaryRows.push({
      label: 'Beneficio Socio Mensajero (-10%)',
      value: `-${formatCopPdf(riderDiscount)}`,
      color: COLORS.blue600,
    });
  }
  if (couponDiscount > 0) {
    summaryRows.push({
      label: `Cupón (${data.couponCode || 'PROMO'})`,
      value: `-${formatCopPdf(couponDiscount)}`,
      color: COLORS.green600,
    });
  }
  summaryRows.push({
    label: 'Costo de domicilio',
    value: deliveryFee > 0 ? formatCopPdf(deliveryFee) : 'GRATIS',
    color: COLORS.slate700,
  });

  const summaryX = left + 258;
  const summaryW = CONTENT_WIDTH - 258;
  const summaryH = summaryRows.length * 18 + 44;

  drawRectFromTop(page, summaryX, cursorY, summaryW, summaryH, {
    fill: COLORS.slate50,
    borderColor: COLORS.slate200,
    borderWidth: 1,
  });

  let sy = cursorY + 10;
  for (const row of summaryRows) {
    drawTextLeft(
      page,
      row.label,
      summaryX + 12,
      sy,
      fontRegular,
      9.5,
      row.color,
    );
    drawTextRight(page, row.value, right - 12, sy, fontBold, 9.5, row.color);
    sy += 18;
  }

  sy += 2;
  drawHLine(page, summaryX + 12, right - 12, sy, COLORS.slate300, 1);
  sy += 9;

  drawTextLeft(
    page,
    isPaid ? 'TOTAL PAGADO' : 'TOTAL A PAGAR',
    summaryX + 12,
    sy + 1,
    fontBold,
    11.5,
    COLORS.slate900,
  );
  drawTextRight(
    page,
    `${formatCopPdf(total)} COP`,
    right - 12,
    sy,
    fontBold,
    13.5,
    COLORS.brand,
  );

  cursorY += summaryH + 26;

  // ── Bloque de recepción física para restaurantes / comercios ──
  if (cursorY + 75 > 760) {
    page = createPage();
    cursorY = 38;
  }

  drawHLine(page, left, right, cursorY, COLORS.slate300, 0.75);
  cursorY += 12;

  drawTextLeft(
    page,
    'CONTROL DE RECEPCIÓN FÍSICA (RESTAURANTES / COMERCIOS)',
    left,
    cursorY,
    fontBold,
    8.5,
    COLORS.slate600,
  );
  cursorY += 28;

  drawHLine(page, left, left + 290, cursorY, COLORS.slate400, 0.75);
  drawHLine(page, left + 320, right, cursorY, COLORS.slate400, 0.75);

  drawTextLeft(
    page,
    'Nombre y firma de quien recibe',
    left,
    cursorY + 5,
    fontRegular,
    8,
    COLORS.slate500,
  );
  drawTextLeft(
    page,
    'Fecha y hora de recepción',
    left + 320,
    cursorY + 5,
    fontRegular,
    8,
    COLORS.slate500,
  );

  cursorY += 28;
  drawTextCenter(
    page,
    `Comprobante comercial emitido por DeliveryPro · ${invoiceNumber} · ID: ${data.orderId}`,
    PAGE_WIDTH / 2,
    cursorY,
    fontRegular,
    7.5,
    COLORS.slate400,
  );

  const bytes = await pdfDoc.save();
  return Buffer.from(bytes);
}
