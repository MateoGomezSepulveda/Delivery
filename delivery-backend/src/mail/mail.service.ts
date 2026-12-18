import { Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as dns from 'dns';
import * as nodemailer from 'nodemailer';
import {
  buildInvoiceFilename,
  buildInvoiceNumber,
  generateOrderInvoicePdf,
  type InvoicePdfFormat,
  normalizeInvoiceFormat,
  signInvoicePdfParams,
  verifyInvoicePdfSignature,
} from './invoice-pdf.util';

const SMTP_CONNECTION_TIMEOUT_MS = 4000;
const SMTP_GREETING_TIMEOUT_MS = 4000;
const SMTP_SOCKET_TIMEOUT_MS = 6000;
const SMTP_DNS_TIMEOUT_MS = 3000;
const SEND_MAIL_OVERALL_TIMEOUT_MS = 10000;

export interface SendMailResult {
  sent: boolean;
  previewUrl?: string;
  provider: 'smtp' | 'ethereal' | 'console';
}

export interface OrderInvoiceItem {
  name: string;
  quantity: number;
  price: number;
}

export interface OrderInvoiceEmailData {
  to: string;
  customerName?: string;
  customerPhone?: string;
  orderId: string;
  items: OrderInvoiceItem[];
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
  createdAt?: Date | string;
  paidAt?: Date | string | null;
}

const ORDER_STATUS_LABELS: Record<string, { label: string; color: string }> = {
  PENDING: { label: 'Pendiente', color: '#d97706' },
  PAID: { label: 'Pagado', color: '#16a34a' },
  CONFIRMED: { label: 'Confirmado', color: '#ea580c' },
  PREPARING: { label: 'En preparación', color: '#ea580c' },
  OUT_FOR_DELIVERY: { label: 'En camino hacia tu dirección', color: '#2563eb' },
  DELIVERED: { label: 'Entregado', color: '#16a34a' },
  CANCELLED: { label: 'Cancelado', color: '#dc2626' },
  FAILED: { label: 'Pago rechazado', color: '#dc2626' },
};

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private transporter: nodemailer.Transporter | null = null;
  private initPromise: Promise<void> | null = null;
  private provider: 'smtp' | 'ethereal' | 'console' = 'console';

  constructor(@Optional() private readonly configService?: ConfigService) {
    const nodeEnv =
      this.configService?.get<string>('NODE_ENV') ?? process.env.NODE_ENV;
    if (nodeEnv !== 'test') {
      this.initPromise = this.initTransporter();
    }
  }

  private getConfigValue(key: string): string {
    const value = this.configService
      ? this.configService.get<string>(key)
      : process.env[key];
    return (value ?? '').trim();
  }

  private getFromAddress(): string {
    return (
      this.getConfigValue('MAIL_FROM') ||
      '"DeliveryPro" <noreply@deliverypro.com>'
    );
  }

  private async initTransporter(): Promise<void> {
    const smtpHost = this.getConfigValue('SMTP_HOST');
    const smtpUser = this.getConfigValue('SMTP_USER');
    const rawSmtpPass = this.getConfigValue('SMTP_PASS');
    const smtpPass = smtpHost.toLowerCase().includes('gmail')
      ? rawSmtpPass.replace(/\s+/g, '')
      : rawSmtpPass;

    if (smtpHost && smtpUser && smtpPass) {
      try {
        dns.setDefaultResultOrder('ipv4first');
      } catch {
        // Ignore if runtime does not support changing DNS result order
      }

      const smtpPort = Number(this.getConfigValue('SMTP_PORT') || 587);
      const smtpSecureRaw = this.getConfigValue('SMTP_SECURE');
      const secure =
        smtpSecureRaw !== '' ? smtpSecureRaw === 'true' : smtpPort === 465;

      this.transporter = nodemailer.createTransport({
        host: smtpHost,
        port: smtpPort,
        secure,
        connectionTimeout: SMTP_CONNECTION_TIMEOUT_MS,
        greetingTimeout: SMTP_GREETING_TIMEOUT_MS,
        socketTimeout: SMTP_SOCKET_TIMEOUT_MS,
        dnsTimeout: SMTP_DNS_TIMEOUT_MS,
        auth: {
          user: smtpUser,
          pass: smtpPass,
        },
      });
      this.provider = 'smtp';
      this.logger.log(
        `Transporter SMTP configurado (${smtpHost}:${smtpPort}).`,
      );
      return;
    }

    try {
      const testAccount = await nodemailer.createTestAccount();
      this.transporter = nodemailer.createTransport({
        host: 'smtp.ethereal.email',
        port: 587,
        secure: false,
        connectionTimeout: SMTP_CONNECTION_TIMEOUT_MS,
        greetingTimeout: SMTP_GREETING_TIMEOUT_MS,
        socketTimeout: SMTP_SOCKET_TIMEOUT_MS,
        dnsTimeout: SMTP_DNS_TIMEOUT_MS,
        auth: {
          user: testAccount.user,
          pass: testAccount.pass,
        },
      });
      this.provider = 'ethereal';
      this.logger.log('Cuenta de Ethereal lista para enviar correos.');
    } catch (error) {
      this.provider = 'console';
      this.logger.warn(
        'No se pudo inicializar Ethereal; los correos se registrarán en consola.',
      );
      this.logger.debug(error);
    }
  }

  private async ensureTransporter(): Promise<nodemailer.Transporter | null> {
    const nodeEnv =
      this.configService?.get<string>('NODE_ENV') ?? process.env.NODE_ENV;
    if (nodeEnv === 'test') {
      return null;
    }

    if (!this.transporter) {
      if (!this.initPromise) {
        this.initPromise = this.initTransporter();
      }
      await this.initPromise;
      if (!this.transporter) {
        this.initPromise = null;
      }
    }

    return this.transporter;
  }

  private escapeHtml(text: string): string {
    return text
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  private formatCop(amount: number): string {
    const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
    return `$${safe.toLocaleString('es-CO')}`;
  }

  private formatDateBogota(raw?: Date | string | null): string {
    const date = raw ? new Date(raw) : new Date();
    if (Number.isNaN(date.getTime())) {
      return new Date().toISOString().slice(0, 10);
    }
    try {
      return new Intl.DateTimeFormat('es-CO', {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone: 'America/Bogota',
      }).format(date);
    } catch {
      return date.toISOString();
    }
  }

  private getFrontendBaseUrl(): string {
    return (
      this.getConfigValue('FRONTEND_URL') || 'https://deliveryproo.com'
    ).replace(/\/+$/, '');
  }

  private getApiBaseUrl(): string {
    return (this.getConfigValue('APP_URL') || 'http://localhost:3000').replace(
      /\/+$/,
      '',
    );
  }

  private getInvoiceSigningSecret(): string {
    return (
      this.getConfigValue('JWT_SECRET') ||
      process.env.JWT_SECRET ||
      ''
    ).trim();
  }

  buildSignedInvoicePdfUrl(
    orderId: string,
    ttlSeconds = 60 * 60 * 24 * 30,
    download = false,
    format: InvoicePdfFormat = 'letter',
  ): string | undefined {
    const secret = this.getInvoiceSigningSecret();
    if (!secret || !orderId) return undefined;
    const { exp, sig } = signInvoicePdfParams(orderId, secret, ttlSeconds);
    const params = [
      `exp=${encodeURIComponent(exp)}`,
      `sig=${encodeURIComponent(sig)}`,
    ];
    if (format !== 'letter') {
      params.push(`format=${encodeURIComponent(format)}`);
    }
    if (download) {
      params.push('download=1');
    }
    return `${this.getApiBaseUrl()}/api/v1/orders/${encodeURIComponent(orderId)}/invoice-pdf/public?${params.join('&')}`;
  }

  verifySignedInvoicePdf(orderId: string, exp?: string, sig?: string): boolean {
    return verifyInvoicePdfSignature(
      orderId,
      exp,
      sig,
      this.getInvoiceSigningSecret(),
    );
  }

  async generateInvoicePdfBuffer(
    data: OrderInvoiceEmailData,
    rawFormat?: string,
  ): Promise<{
    buffer: Buffer;
    filename: string;
    invoiceNumber: string;
    format: InvoicePdfFormat;
  }> {
    const format = normalizeInvoiceFormat(rawFormat);
    const buffer = await generateOrderInvoicePdf(data, format);
    return {
      buffer,
      filename: buildInvoiceFilename(data.orderId, format),
      invoiceNumber: buildInvoiceNumber(data.orderId),
      format,
    };
  }

  private async sendMailWithTimeout(
    transporter: nodemailer.Transporter,
    options: nodemailer.SendMailOptions,
    timeoutMs = SEND_MAIL_OVERALL_TIMEOUT_MS,
  ): Promise<nodemailer.SentMessageInfo> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const sendPromise = transporter.sendMail(options);

    try {
      return await Promise.race([
        sendPromise,
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            reject(
              new Error(
                `SMTP sendMail excedió el tiempo límite de ${timeoutMs}ms`,
              ),
            );
          }, timeoutMs);
          timer.unref?.();
        }),
      ]);
    } catch (error) {
      // Evita UnhandledPromiseRejection si sendMail falla después del timeout
      sendPromise.catch(() => undefined);
      throw error;
    } finally {
      if (timer) {
        clearTimeout(timer);
      }
    }
  }

  async sendEmailVerification(
    to: string,
    name: string,
    code: string,
    verificationUrl: string,
  ): Promise<SendMailResult> {
    const transporter = await this.ensureTransporter();
    const safeName = this.escapeHtml(name);
    const safeCode = this.escapeHtml(code);
    const safeUrl = this.escapeHtml(verificationUrl);

    if (!transporter) {
      this.logger.log(
        `[VERIFICACIÓN DE CORREO] Destinatario: ${to} | Código: ${code} | Enlace: ${verificationUrl}`,
      );
      return { sent: false, provider: 'console' };
    }

    try {
      const info = await this.sendMailWithTimeout(transporter, {
        from: this.getFromAddress(),
        to,
        subject: `${code} es tu código de verificación — DeliveryPro`,
        text: `Hola ${name},\n\nGracias por registrarte en DeliveryPro. Tu código de verificación es: ${code}\n\nTambién puedes confirmar tu correo haciendo clic en este enlace (válido por 15 minutos):\n${verificationUrl}\n\nSi no creaste esta cuenta, puedes ignorar este mensaje.`,
        html: `
          <div style="background-color:#f8fafc;padding:32px 16px;font-family:'Segoe UI',Arial,sans-serif;color:#0f172a;">
            <div style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:20px;overflow:hidden;box-shadow:0 10px 25px rgba(15,23,42,0.06);">
              <div style="background:linear-gradient(135deg,#ea580c 0%,#dc2626 100%);padding:28px 32px;text-align:center;color:#ffffff;">
                <h1 style="margin:0;font-size:24px;font-weight:800;letter-spacing:-0.02em;">DeliveryPro</h1>
                <p style="margin:6px 0 0;font-size:12px;letter-spacing:0.08em;text-transform:uppercase;opacity:0.9;">Quesos &amp; Charcutería</p>
              </div>
              <div style="padding:32px;">
                <h2 style="margin:0 0 12px;font-size:20px;font-weight:800;color:#0f172a;">Confirma tu correo electrónico</h2>
                <p style="margin:0 0 20px;font-size:14px;line-height:1.6;color:#475569;">
                  ¡Hola, <strong>${safeName}</strong>! Ya casi terminas de crear tu cuenta en <strong>DeliveryPro</strong>.
                  Ingresa el siguiente código de 6 dígitos en la aplicación o haz clic en el botón de verificación:
                </p>
                <div style="background:#fff7ed;border:1px dashed #fdba74;border-radius:16px;padding:20px;text-align:center;margin:24px 0;">
                  <span style="display:block;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.12em;color:#c2410c;margin-bottom:8px;">
                    Tu código de verificación
                  </span>
                  <span style="font-family:Consolas,Monaco,'Courier New',monospace;font-size:34px;font-weight:800;letter-spacing:0.28em;color:#0f172a;">
                    ${safeCode}
                  </span>
                </div>
                <div style="text-align:center;margin:28px 0;">
                  <a href="${safeUrl}" style="display:inline-block;background:#ea580c;color:#ffffff;text-decoration:none;font-size:14px;font-weight:700;padding:14px 28px;border-radius:12px;">
                    Verificar mi correo ahora
                  </a>
                </div>
                <p style="margin:0 0 8px;font-size:12px;color:#64748b;line-height:1.5;">
                  Este código y enlace vencen en <strong>15 minutos</strong>. Si el botón no funciona, copia y pega este enlace en tu navegador:
                </p>
                <p style="margin:0;font-size:11px;word-break:break-all;color:#ea580c;">
                  <a href="${safeUrl}" style="color:#ea580c;">${safeUrl}</a>
                </p>
              </div>
              <div style="background:#f8fafc;border-top:1px solid #e2e8f0;padding:18px 32px;text-align:center;font-size:11px;color:#64748b;">
                Si no solicitaste crear una cuenta en DeliveryPro, puedes ignorar este correo de forma segura.
              </div>
            </div>
          </div>
        `,
      });

      const testUrl = nodemailer.getTestMessageUrl(info);
      const previewUrl = typeof testUrl === 'string' ? testUrl : undefined;
      if (previewUrl) {
        this.logger.log(
          `Correo de verificación enviado (Ethereal): ${previewUrl}`,
        );
      } else {
        this.logger.log(`Correo de verificación enviado a ${to}`);
      }

      return {
        sent: true,
        previewUrl,
        provider: this.provider,
      };
    } catch (error) {
      this.logger.error(`Error enviando correo de verificación a ${to}`, error);
      this.logger.log(
        `[FALLBACK VERIFICACIÓN] Destinatario: ${to} | Código: ${code} | Enlace: ${verificationUrl}`,
      );
      return { sent: false, provider: 'console' };
    }
  }

  async sendPasswordResetEmail(
    to: string,
    name: string,
    resetUrl: string,
  ): Promise<SendMailResult> {
    const transporter = await this.ensureTransporter();
    const safeName = this.escapeHtml(name || 'Cliente');
    const safeUrl = this.escapeHtml(resetUrl);

    if (!transporter) {
      this.logger.log(
        `[RECUPERACIÓN DE CONTRASEÑA] Destinatario: ${to} | Enlace: ${resetUrl}`,
      );
      return { sent: false, provider: 'console' };
    }

    try {
      const info = await this.sendMailWithTimeout(transporter, {
        from: this.getFromAddress(),
        to,
        subject: 'Restablece tu contraseña — DeliveryPro',
        text: `Hola ${name || 'Cliente'},\n\nRecibimos una solicitud para restablecer la contraseña de tu cuenta en DeliveryPro.\n\nAbre este enlace seguro (válido por 15 minutos) para definir tu nueva contraseña:\n${resetUrl}\n\nSi no realizaste esta solicitud, puedes ignorar este mensaje de forma segura.`,
        html: `
          <div style="background-color:#f8fafc;padding:32px 16px;font-family:'Segoe UI',Arial,sans-serif;color:#0f172a;">
            <div style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:20px;overflow:hidden;box-shadow:0 10px 25px rgba(15,23,42,0.06);">
              <div style="background:linear-gradient(135deg,#ea580c 0%,#dc2626 100%);padding:28px 32px;text-align:center;color:#ffffff;">
                <h1 style="margin:0;font-size:24px;font-weight:800;letter-spacing:-0.02em;">DeliveryPro</h1>
                <p style="margin:6px 0 0;font-size:12px;letter-spacing:0.08em;text-transform:uppercase;opacity:0.9;">Seguridad de tu Cuenta</p>
              </div>
              <div style="padding:32px;">
                <h2 style="margin:0 0 12px;font-size:20px;font-weight:800;color:#0f172a;">Restablece tu contraseña</h2>
                <p style="margin:0 0 20px;font-size:14px;line-height:1.6;color:#475569;">
                  ¡Hola, <strong>${safeName}</strong>! Recibimos una solicitud para cambiar la contraseña de tu cuenta en <strong>DeliveryPro</strong>.
                  Haz clic en el siguiente botón para crear una nueva clave:
                </p>
                <div style="text-align:center;margin:28px 0;">
                  <a href="${safeUrl}" style="display:inline-block;background:#ea580c;color:#ffffff;text-decoration:none;font-size:14px;font-weight:700;padding:14px 28px;border-radius:12px;">
                    Restablecer mi contraseña
                  </a>
                </div>
                <p style="margin:0 0 8px;font-size:12px;color:#64748b;line-height:1.5;">
                  Este enlace es de un solo uso y vence en <strong>15 minutos</strong>. Si el botón no funciona, copia y pega este enlace en tu navegador:
                </p>
                <p style="margin:0;font-size:11px;word-break:break-all;color:#ea580c;">
                  <a href="${safeUrl}" style="color:#ea580c;">${safeUrl}</a>
                </p>
              </div>
              <div style="background:#f8fafc;border-top:1px solid #e2e8f0;padding:18px 32px;text-align:center;font-size:11px;color:#64748b;">
                Si no solicitaste restablecer tu contraseña, ignora este correo. Tu clave actual seguirá intacta.
              </div>
            </div>
          </div>
        `,
      });

      const testUrl = nodemailer.getTestMessageUrl(info);
      const previewUrl = typeof testUrl === 'string' ? testUrl : undefined;
      if (previewUrl) {
        this.logger.log(
          `Correo de recuperación enviado (Ethereal): ${previewUrl}`,
        );
      } else {
        this.logger.log(`Correo de recuperación enviado a ${to}`);
      }

      return {
        sent: true,
        previewUrl,
        provider: this.provider,
      };
    } catch (error) {
      this.logger.error(`Error enviando correo de recuperación a ${to}`, error);
      this.logger.log(
        `[FALLBACK RECUPERACIÓN] Destinatario: ${to} | Enlace: ${resetUrl}`,
      );
      return { sent: false, provider: 'console' };
    }
  }

  async sendOrderInvoiceEmail(
    data: OrderInvoiceEmailData,
  ): Promise<SendMailResult & { invoiceNumber: string }> {
    const shortCode = String(data.orderId || '')
      .slice(-6)
      .toUpperCase();
    const invoiceNumber = `DP-${shortCode || '000000'}`;
    const transporter = await this.ensureTransporter();

    const isPaid = data.paymentStatus === 'PAID';
    const isCash = data.paymentMethod === 'CASH_ON_DELIVERY';
    const statusBadgeText = isPaid
      ? 'PAGADO'
      : isCash
        ? 'CONTRAENTREGA'
        : 'PENDIENTE DE PAGO';
    const statusBadgeBg = isPaid ? '#dcfce7' : '#fef3c7';
    const statusBadgeColor = isPaid ? '#166534' : '#92400e';
    const paymentMethodLabel = isCash
      ? 'Efectivo Contraentrega'
      : 'Pago en Línea (MercadoPago)';

    const deliveryFee = Math.max(0, Math.round(Number(data.deliveryFee ?? 0)));
    const subtotal = Math.max(
      0,
      Math.round(
        Number(
          data.subtotal ??
            data.items.reduce((sum, i) => sum + i.price * i.quantity, 0),
        ),
      ),
    );
    const riderDiscount = Math.max(
      0,
      Math.round(Number(data.riderDiscount ?? 0)),
    );
    const couponDiscount = Math.max(
      0,
      Math.round(Number(data.couponDiscount ?? 0)),
    );
    const total = Math.max(0, Math.round(Number(data.total ?? 0)));
    const formattedDate = this.formatDateBogota(data.paidAt ?? data.createdAt);
    const orderTrackingUrl = `${this.getFrontendBaseUrl()}/orders/${encodeURIComponent(data.orderId)}`;
    const signedPdfUrl = this.buildSignedInvoicePdfUrl(
      data.orderId,
      60 * 60 * 24 * 30,
      false,
      'letter',
    );
    const signedPosPdfUrl = this.buildSignedInvoicePdfUrl(
      data.orderId,
      60 * 60 * 24 * 30,
      false,
      'pos80',
    );
    const printInvoiceUrl = signedPdfUrl || `${orderTrackingUrl}?print=1`;
    const printPosUrl =
      signedPosPdfUrl || `${orderTrackingUrl}?print=1&format=pos80`;
    const pdfFilename = buildInvoiceFilename(data.orderId, 'letter');
    const posFilename = buildInvoiceFilename(data.orderId, 'pos80');

    if (!transporter) {
      this.logger.log(
        `[FACTURA ${invoiceNumber}] Destinatario: ${data.to} | Total: ${this.formatCop(total)} | Estado: ${statusBadgeText}`,
      );
      return { sent: false, provider: 'console', invoiceNumber };
    }

    const pdfPayload = {
      ...data,
      subtotal,
      riderDiscount,
      couponDiscount,
      deliveryFee,
      total,
    };

    let pdfBuffer: Buffer | undefined;
    let posPdfBuffer: Buffer | undefined;
    try {
      [pdfBuffer, posPdfBuffer] = await Promise.all([
        generateOrderInvoicePdf(pdfPayload, 'letter'),
        generateOrderInvoicePdf(pdfPayload, 'pos80'),
      ]);
    } catch (pdfErr) {
      this.logger.warn(
        `No se pudieron adjuntar los PDFs para la factura ${invoiceNumber}; se enviará solo HTML: ${(pdfErr as Error).message}`,
      );
    }

    const safeName = this.escapeHtml(data.customerName || 'Cliente');
    const safeEmail = this.escapeHtml(data.to);
    const safePhone = data.customerPhone
      ? this.escapeHtml(data.customerPhone)
      : '';
    const safeAddress = this.escapeHtml(
      data.address || 'Dirección registrada por el cliente',
    );
    const safeOrderId = this.escapeHtml(data.orderId);
    const safePaymentId = data.paymentId ? this.escapeHtml(data.paymentId) : '';
    const safeCouponCode = data.couponCode
      ? this.escapeHtml(data.couponCode)
      : '';
    const safeOrderUrl = this.escapeHtml(orderTrackingUrl);
    const safePrintUrl = this.escapeHtml(printInvoiceUrl);
    const safePrintPosUrl = this.escapeHtml(printPosUrl);
    const safePdfFilename = this.escapeHtml(pdfFilename);
    const safePosFilename = this.escapeHtml(posFilename);

    const itemsRowsHtml = data.items
      .map((item) => {
        const lineTotal = Math.round(item.price * item.quantity);
        return `
          <tr>
            <td style="padding:10px 8px;border-bottom:1px solid #f1f5f9;font-size:13px;color:#0f172a;font-weight:600;">
              ${this.escapeHtml(item.name || 'Producto')}
            </td>
            <td style="padding:10px 8px;border-bottom:1px solid #f1f5f9;font-size:13px;color:#475569;text-align:center;">
              ${item.quantity}
            </td>
            <td style="padding:10px 8px;border-bottom:1px solid #f1f5f9;font-size:13px;color:#475569;text-align:right;white-space:nowrap;">
              ${this.formatCop(item.price)}
            </td>
            <td style="padding:10px 8px;border-bottom:1px solid #f1f5f9;font-size:13px;color:#0f172a;font-weight:700;text-align:right;white-space:nowrap;">
              ${this.formatCop(lineTotal)}
            </td>
          </tr>
        `;
      })
      .join('');

    const itemsPlainText = data.items
      .map(
        (item) =>
          `- ${item.quantity}x ${item.name} (${this.formatCop(item.price)} c/u) = ${this.formatCop(item.price * item.quantity)}`,
      )
      .join('\n');

    const cashDetailHtml =
      isCash && data.cashAmountGiven && data.cashAmountGiven > 0
        ? `<p style="margin:6px 0 0;font-size:12px;color:#166534;">Pagas con <strong>${this.formatCop(data.cashAmountGiven)}</strong>${data.changeDue && data.changeDue > 0 ? ` · Vueltas: <strong>${this.formatCop(data.changeDue)}</strong>` : ' · Pago exacto'}</p>`
        : '';

    const subject = isPaid
      ? `Factura de compra ${invoiceNumber} — Pago confirmado · DeliveryPro`
      : `Comprobante de pedido ${invoiceNumber} — DeliveryPro`;

    const text = [
      `DeliveryPro — Comprobante de Compra ${invoiceNumber}`,
      `Estado: ${statusBadgeText}`,
      `Fecha: ${formattedDate}`,
      `Cliente: ${data.customerName || 'Cliente'} (${data.to})`,
      data.customerPhone ? `Celular: ${data.customerPhone}` : '',
      `Dirección de entrega: ${data.address}`,
      `Método de pago: ${paymentMethodLabel}`,
      data.paymentId ? `Referencia MercadoPago: ${data.paymentId}` : '',
      '',
      'Productos:',
      itemsPlainText,
      '',
      `Subtotal: ${this.formatCop(subtotal)}`,
      riderDiscount > 0
        ? `Descuento Socio (-10%): -${this.formatCop(riderDiscount)}`
        : '',
      couponDiscount > 0
        ? `Cupón (${data.couponCode || 'PROMO'}): -${this.formatCop(couponDiscount)}`
        : '',
      `Costo de domicilio: ${deliveryFee > 0 ? this.formatCop(deliveryFee) : 'GRATIS'}`,
      `TOTAL: ${this.formatCop(total)} COP`,
      '',
      `Imprimir tirilla térmica POS (80mm): ${printPosUrl}`,
      `Imprimir o descargar factura Carta PDF: ${printInvoiceUrl}`,
      `Ver seguimiento del pedido: ${orderTrackingUrl}`,
    ]
      .filter(Boolean)
      .join('\n');

    const attachments: nodemailer.SendMailOptions['attachments'] = [];
    if (pdfBuffer) {
      attachments.push({
        filename: pdfFilename,
        content: pdfBuffer,
        contentType: 'application/pdf',
      });
    }
    if (posPdfBuffer) {
      attachments.push({
        filename: posFilename,
        content: posPdfBuffer,
        contentType: 'application/pdf',
      });
    }

    try {
      const info = await this.sendMailWithTimeout(transporter, {
        from: this.getFromAddress(),
        to: data.to,
        subject,
        text,
        attachments: attachments.length > 0 ? attachments : undefined,
        html: `
          <style>@media print { .no-print { display: none !important; } }</style>
          <div style="background-color:#f8fafc;padding:28px 14px;font-family:'Segoe UI',Arial,sans-serif;color:#0f172a;">
            <div style="max-width:580px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:20px;overflow:hidden;box-shadow:0 10px 25px rgba(15,23,42,0.06);">
              <div style="background:linear-gradient(135deg,#ea580c 0%,#dc2626 100%);padding:26px 28px;color:#ffffff;">
                <table width="100%" cellpadding="0" cellspacing="0" role="presentation">
                  <tr>
                    <td>
                      <h1 style="margin:0;font-size:23px;font-weight:800;letter-spacing:-0.02em;">DeliveryPro</h1>
                      <p style="margin:4px 0 0;font-size:11px;letter-spacing:0.08em;text-transform:uppercase;opacity:0.92;">Comprobante Electrónico de Compra</p>
                    </td>
                    <td style="text-align:right;vertical-align:top;">
                      <span style="display:inline-block;background:${statusBadgeBg};color:${statusBadgeColor};font-size:11px;font-weight:800;padding:5px 11px;border-radius:999px;letter-spacing:0.04em;">
                        ${statusBadgeText}
                      </span>
                      <p style="margin:6px 0 0;font-size:13px;font-weight:800;font-family:Consolas,monospace;">${invoiceNumber}</p>
                    </td>
                  </tr>
                </table>
              </div>

              <div style="padding:26px 28px;">
                <p style="margin:0 0 18px;font-size:14px;line-height:1.6;color:#475569;">
                  ¡Gracias por tu compra, <strong>${safeName}</strong>! Aquí tienes el resumen y comprobante de tu pedido en <strong>DeliveryPro</strong>.
                </p>

                <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:14px;padding:16px;margin-bottom:20px;font-size:12.5px;line-height:1.65;color:#334155;">
                  <p style="margin:0;"><strong>Factura / Comprobante:</strong> ${invoiceNumber} &nbsp;·&nbsp; <strong>Fecha:</strong> ${this.escapeHtml(formattedDate)}</p>
                  <p style="margin:4px 0 0;"><strong>Cliente:</strong> ${safeName} (${safeEmail})${safePhone ? ` · ${safePhone}` : ''}</p>
                  <p style="margin:4px 0 0;"><strong>Dirección de entrega:</strong> ${safeAddress}</p>
                  <p style="margin:4px 0 0;"><strong>Método de pago:</strong> ${paymentMethodLabel}${safePaymentId ? ` · Ref. <code>${safePaymentId}</code>` : ''}</p>
                  ${cashDetailHtml}
                </div>

                <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="border-collapse:collapse;margin-bottom:18px;">
                  <thead>
                    <tr style="background:#f8fafc;">
                      <th style="padding:10px 8px;text-align:left;font-size:11px;text-transform:uppercase;letter-spacing:0.06em;color:#64748b;border-bottom:2px solid #e2e8f0;">Producto</th>
                      <th style="padding:10px 8px;text-align:center;font-size:11px;text-transform:uppercase;letter-spacing:0.06em;color:#64748b;border-bottom:2px solid #e2e8f0;">Cant.</th>
                      <th style="padding:10px 8px;text-align:right;font-size:11px;text-transform:uppercase;letter-spacing:0.06em;color:#64748b;border-bottom:2px solid #e2e8f0;">Unit.</th>
                      <th style="padding:10px 8px;text-align:right;font-size:11px;text-transform:uppercase;letter-spacing:0.06em;color:#64748b;border-bottom:2px solid #e2e8f0;">Subtotal</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${itemsRowsHtml}
                  </tbody>
                </table>

                <div style="border-top:1px solid #e2e8f0;padding-top:14px;">
                  <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="font-size:13px;color:#475569;">
                    <tr>
                      <td style="padding:4px 0;">Subtotal productos</td>
                      <td style="padding:4px 0;text-align:right;font-weight:600;color:#0f172a;">${this.formatCop(subtotal)}</td>
                    </tr>
                    ${
                      riderDiscount > 0
                        ? `<tr>
                      <td style="padding:4px 0;color:#2563eb;font-weight:600;">Beneficio Socio Mensajero (-10%)</td>
                      <td style="padding:4px 0;text-align:right;color:#2563eb;font-weight:700;">-${this.formatCop(riderDiscount)}</td>
                    </tr>`
                        : ''
                    }
                    ${
                      couponDiscount > 0
                        ? `<tr>
                      <td style="padding:4px 0;color:#16a34a;font-weight:600;">Cupón aplicado (${safeCouponCode || 'PROMO'})</td>
                      <td style="padding:4px 0;text-align:right;color:#16a34a;font-weight:700;">-${this.formatCop(couponDiscount)}</td>
                    </tr>`
                        : ''
                    }
                    <tr>
                      <td style="padding:4px 0;">Costo de domicilio</td>
                      <td style="padding:4px 0;text-align:right;font-weight:600;color:#0f172a;">${deliveryFee > 0 ? this.formatCop(deliveryFee) : 'GRATIS'}</td>
                    </tr>
                    <tr>
                      <td style="padding:12px 0 4px;border-top:2px solid #e2e8f0;font-size:16px;font-weight:800;color:#0f172a;">
                        ${isPaid ? 'Total Pagado' : 'Total a Pagar'}
                      </td>
                      <td style="padding:12px 0 4px;border-top:2px solid #e2e8f0;text-align:right;font-size:20px;font-weight:800;color:#ea580c;white-space:nowrap;">
                        ${this.formatCop(total)} COP
                      </td>
                    </tr>
                  </table>
                </div>

                ${
                  pdfBuffer
                    ? `<div class="no-print" style="margin:20px 0 18px;padding:12px 14px;border-radius:12px;background:#fff7ed;border:1px solid #fed7aa;font-size:12.5px;color:#9a3412;line-height:1.55;">
                  <strong>Facturas listas para imprimir:</strong> Adjuntamos 2 archivos PDF:
                  <br />• <strong>${safePosFilename}</strong> — formato tirilla térmica <strong>POS 80mm</strong> para impresoras pequeñas de restaurante.
                  <br />• <strong>${safePdfFilename}</strong> — formato tamaño <strong>Carta</strong> con firma de recepción para contabilidad.
                </div>`
                    : ''
                }

                <div class="no-print" style="text-align:center;margin:22px 0 6px;">
                  <a href="${safePrintPosUrl}" style="display:inline-block;background:#0f172a;color:#ffffff;text-decoration:none;font-size:13px;font-weight:700;padding:11px 18px;border-radius:12px;margin:4px;">
                    Imprimir Tirilla POS (80mm)
                  </a>
                  <a href="${safePrintUrl}" style="display:inline-block;background:#ea580c;color:#ffffff;text-decoration:none;font-size:13px;font-weight:700;padding:11px 18px;border-radius:12px;margin:4px;">
                    Imprimir Factura Carta (PDF)
                  </a>
                  <br />
                  <a href="${safeOrderUrl}" style="display:inline-block;background:#ffffff;color:#0f172a;text-decoration:none;font-size:12.5px;font-weight:700;padding:9px 18px;border-radius:10px;border:1px solid #cbd5e1;margin:8px 4px 0;">
                    Ver seguimiento del pedido
                  </a>
                </div>
              </div>

              <div style="background:#f8fafc;border-top:1px solid #e2e8f0;padding:16px 28px;text-align:center;font-size:11px;color:#64748b;line-height:1.5;">
                ID de orden: <span style="font-family:Consolas,monospace;">${safeOrderId}</span><br />
                Conserva este comprobante para cualquier consulta sobre tu pedido en DeliveryPro.
              </div>
            </div>
          </div>
        `,
      });

      const testUrl = nodemailer.getTestMessageUrl(info);
      const previewUrl = typeof testUrl === 'string' ? testUrl : undefined;
      if (previewUrl) {
        this.logger.log(
          `Factura ${invoiceNumber} enviada (Ethereal): ${previewUrl}`,
        );
      } else {
        this.logger.log(
          `Factura ${invoiceNumber} enviada por correo a ${data.to}`,
        );
      }

      return {
        sent: true,
        previewUrl,
        provider: this.provider,
        invoiceNumber,
      };
    } catch (error) {
      this.logger.error(
        `Error enviando factura ${invoiceNumber} a ${data.to}`,
        error,
      );
      return { sent: false, provider: 'console', invoiceNumber };
    }
  }

  async sendOrderStatusEmail(to: string, orderId: string, status: string) {
    const transporter = await this.ensureTransporter();
    if (!transporter) {
      this.logger.warn('El transporter de correos aún no está listo.');
      return;
    }
    const shortId = orderId.slice(-6).toUpperCase();
    const statusMeta = ORDER_STATUS_LABELS[status] ?? {
      label: status,
      color: '#ea580c',
    };
    const safeOrderUrl = this.escapeHtml(
      `${this.getFrontendBaseUrl()}/orders/${encodeURIComponent(orderId)}`,
    );

    try {
      const info = await this.sendMailWithTimeout(transporter, {
        from: this.getFromAddress(),
        to,
        subject: `Pedido #${shortId}: ${statusMeta.label} — DeliveryPro`,
        text: `Hola, tu pedido #${shortId} en DeliveryPro ahora se encuentra en estado: ${statusMeta.label}.\n\nPuedes seguirlo aquí: ${this.getFrontendBaseUrl()}/orders/${orderId}`,
        html: `
          <div style="background-color:#f8fafc;padding:28px 14px;font-family:'Segoe UI',Arial,sans-serif;color:#0f172a;">
            <div style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:18px;overflow:hidden;">
              <div style="background:linear-gradient(135deg,#ea580c 0%,#dc2626 100%);padding:22px 26px;color:#ffffff;">
                <h1 style="margin:0;font-size:21px;font-weight:800;">DeliveryPro</h1>
                <p style="margin:4px 0 0;font-size:12px;opacity:0.9;">Actualización de tu pedido #${this.escapeHtml(shortId)}</p>
              </div>
              <div style="padding:26px;">
                <h2 style="margin:0 0 10px;font-size:18px;font-weight:800;color:#0f172a;">Tu pedido cambió de estado</h2>
                <p style="margin:0 0 18px;font-size:14px;line-height:1.6;color:#475569;">
                  Queremos avisarte que tu pedido <strong>#${this.escapeHtml(shortId)}</strong> ahora se encuentra en:
                </p>
                <div style="margin:0 0 22px;text-align:center;">
                  <span style="display:inline-block;background:${statusMeta.color};color:#ffffff;font-size:13px;font-weight:800;padding:8px 18px;border-radius:999px;">
                    ${this.escapeHtml(statusMeta.label)}
                  </span>
                </div>
                <div style="text-align:center;">
                  <a href="${safeOrderUrl}" style="display:inline-block;background:#ea580c;color:#ffffff;text-decoration:none;font-size:13px;font-weight:700;padding:12px 24px;border-radius:10px;">
                    Ver seguimiento del pedido
                  </a>
                </div>
              </div>
            </div>
          </div>
        `,
      });
      const testUrl = nodemailer.getTestMessageUrl(info);
      if (typeof testUrl === 'string') {
        this.logger.log(`Correo de estado enviado (Ethereal): ${testUrl}`);
      } else {
        this.logger.log(
          `Correo de estado (${status}) enviado a ${to} para orden #${shortId}`,
        );
      }
    } catch (error) {
      this.logger.error(`Error enviando correo a ${to}`, error);
    }
  }
}
