import * as crypto from 'crypto';
import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  Logger,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MercadoPagoConfig, Preference, Payment } from 'mercadopago';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Order, OrderDocument } from '../orders/schemas/order.schema';
import { OrderStatus } from '../orders/order-status.enum';
import { PaymentStatus } from '../orders/payment-method.enum';
import { EventsGateway } from '../events/events/events.gateway';
import { MailService } from '../mail/mail.service';
import { UsersService } from '../users/users.service';
import {
  isAllowedMobileReturnUrl,
  isCustomMobileScheme,
} from './payment-return.util';

export interface CreatePreferenceOptions {
  platform?: 'web' | 'mobile';
  returnUrl?: string;
}

export interface PaymentMethodsConfig {
  mercadopago: {
    enabled: boolean;
    mode: 'production' | 'sandbox' | 'disabled';
  };
  cashOnDelivery: {
    enabled: boolean;
  };
}

const POST_PAYMENT_STATUSES: OrderStatus[] = [
  OrderStatus.CONFIRMED,
  OrderStatus.PREPARING,
  OrderStatus.OUT_FOR_DELIVERY,
  OrderStatus.DELIVERED,
];

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);
  private client: MercadoPagoConfig | null = null;
  private isSandboxToken = false;
  private webhookSecret = '';

  constructor(
    private readonly configService: ConfigService,
    @InjectModel(Order.name) private readonly orderModel: Model<OrderDocument>,
    @Optional() private readonly eventsGateway?: EventsGateway,
    @Optional() private readonly mailService?: MailService,
    @Optional() private readonly usersService?: UsersService,
  ) {
    const accessToken = this.configService.get<string>(
      'MERCADOPAGO_ACCESS_TOKEN',
    );
    this.webhookSecret = (
      this.configService.get<string>('MERCADOPAGO_WEBHOOK_SECRET') || ''
    ).trim();
    const nodeEnv = this.configService.get<string>('NODE_ENV');

    if (accessToken?.trim()) {
      this.isSandboxToken = accessToken.trim().startsWith('TEST-');
      this.client = new MercadoPagoConfig({
        accessToken: accessToken.trim(),
        options: { timeout: 8000 },
      });
      if (nodeEnv === 'production' && this.isSandboxToken) {
        this.logger.warn(
          'MERCADOPAGO_ACCESS_TOKEN está usando credenciales TEST- (Sandbox) en producción. Reemplázalo por APP_USR- para habilitar cobros reales.',
        );
      }
    } else {
      this.logger.warn('MERCADOPAGO_ACCESS_TOKEN is not defined');
    }
  }

  isConfigured(): boolean {
    return Boolean(this.client);
  }

  getPaymentMethodsConfig(): PaymentMethodsConfig {
    const mode: 'production' | 'sandbox' | 'disabled' = !this.client
      ? 'disabled'
      : this.isSandboxToken
        ? 'sandbox'
        : 'production';

    return {
      mercadopago: {
        enabled: Boolean(this.client),
        mode,
      },
      cashOnDelivery: {
        enabled: true,
      },
    };
  }

  /**
   * Verifica la firma HMAC-SHA256 de Webhooks de MercadoPago (x-signature) cuando
   * MERCADOPAGO_WEBHOOK_SECRET está definido en variables de entorno.
   */
  verifyWebhookSignature(params: {
    xSignature?: string;
    xRequestId?: string;
    dataId?: string;
  }): boolean {
    if (!this.webhookSecret) {
      return true;
    }

    const { xSignature, xRequestId, dataId } = params;
    if (!xSignature) {
      return false;
    }

    const parts = xSignature.split(',').map((part) => part.trim());
    let ts = '';
    let receivedHash = '';

    for (const part of parts) {
      const [key, value] = part.split('=').map((entry) => entry.trim());
      if (key === 'ts' && value) ts = value;
      if (key === 'v1' && value) receivedHash = value;
    }

    if (!ts || !receivedHash) {
      return false;
    }

    const manifestSegments: string[] = [];
    if (dataId) {
      manifestSegments.push(`id:${String(dataId).toLowerCase()};`);
    }
    if (xRequestId) {
      manifestSegments.push(`request-id:${xRequestId};`);
    }
    manifestSegments.push(`ts:${ts};`);

    const expectedHash = crypto
      .createHmac('sha256', this.webhookSecret)
      .update(manifestSegments.join(''))
      .digest('hex');

    const expectedBuf = Buffer.from(expectedHash, 'utf8');
    const receivedBuf = Buffer.from(receivedHash, 'utf8');
    if (expectedBuf.length !== receivedBuf.length) {
      return false;
    }

    return crypto.timingSafeEqual(expectedBuf, receivedBuf);
  }

  private extractProductId(productId: unknown, fallback: string): string {
    if (typeof productId === 'string' && productId.trim()) {
      return productId.trim().slice(0, 64);
    }
    if (productId && typeof productId === 'object') {
      const record = productId as {
        _id?: unknown;
        id?: unknown;
        toHexString?: () => string;
      };
      if (typeof record.toHexString === 'function') {
        return record.toHexString().slice(0, 64);
      }
      if (record._id !== undefined && record._id !== null) {
        return String(record._id).slice(0, 64);
      }
      if (record.id !== undefined && record.id !== null) {
        return String(record.id).slice(0, 64);
      }
    }
    return fallback.slice(0, 64);
  }

  private isPublicHttpsUrl(url?: string): boolean {
    if (!url) return false;
    try {
      const parsed = new URL(url);
      const isLocalHost =
        parsed.hostname === 'localhost' ||
        parsed.hostname === '127.0.0.1' ||
        parsed.hostname === '0.0.0.0';
      return parsed.protocol === 'https:' && !isLocalHost;
    } catch {
      return false;
    }
  }

  async createPreference(
    order: Order,
    orderId: string,
    options?: CreatePreferenceOptions,
  ): Promise<string> {
    if (!this.client) {
      throw new InternalServerErrorException('MercadoPago is not configured');
    }

    try {
      const preference = new Preference(this.client);

      const itemsSubtotal = order.items.reduce(
        (acc, item) => acc + item.price * item.quantity,
        0,
      );
      const deliveryFee = Math.max(
        0,
        Math.round(Number(order.deliveryFee ?? 0)),
      );
      const expectedUndiscountedTotal = Math.round(itemsSubtotal + deliveryFee);
      const hasDiscountOrCustomTotal =
        typeof order.total === 'number' &&
        order.total >= 0 &&
        Math.round(order.total) !== expectedUndiscountedTotal;

      const items = hasDiscountOrCustomTotal
        ? [
            {
              id: orderId,
              title: `Pedido DeliveryPro #${orderId.slice(-6).toUpperCase()}${order.couponCode ? ` (Cupón ${order.couponCode})` : ''}`,
              quantity: 1,
              unit_price: Math.max(1, Math.round(Number(order.total))),
              currency_id: 'COP',
            },
          ]
        : [
            ...order.items.map((item, index) => ({
              id: this.extractProductId(
                item.productId,
                `${orderId}-item-${index + 1}`,
              ),
              title: String(item.name || `Producto ${index + 1}`)
                .trim()
                .slice(0, 250),
              quantity: Math.max(1, Math.round(Number(item.quantity) || 1)),
              unit_price: Math.max(1, Math.round(Number(item.price))),
              currency_id: 'COP',
            })),
            ...(deliveryFee > 0
              ? [
                  {
                    id: 'delivery-fee',
                    title: 'Costo de domicilio',
                    quantity: 1,
                    unit_price: deliveryFee,
                    currency_id: 'COP',
                  },
                ]
              : []),
          ];

      const appUrl = (
        this.configService.get<string>('APP_URL') || 'http://localhost:3000'
      ).replace(/\/+$/, '');
      const webhookBaseUrl = (
        this.configService.get<string>('MERCADOPAGO_WEBHOOK_URL') || appUrl
      ).replace(/\/+$/, '');

      const returnQuery = new URLSearchParams();
      const allowedOrigins = (
        this.configService.get<string>('ALLOWED_ORIGINS') || ''
      )
        .split(',')
        .map((o) => o.trim())
        .filter(Boolean);
      const frontendUrl = this.configService.get<string>('FRONTEND_URL');
      if (frontendUrl) allowedOrigins.push(frontendUrl);

      const safeReturnUrl =
        options?.returnUrl &&
        isAllowedMobileReturnUrl(options.returnUrl, allowedOrigins)
          ? options.returnUrl.trim()
          : undefined;
      const isMobileReturn =
        options?.platform === 'mobile' || isCustomMobileScheme(safeReturnUrl);

      if (isMobileReturn) {
        returnQuery.set('platform', 'mobile');
      }
      if (safeReturnUrl) {
        returnQuery.set('returnUrl', safeReturnUrl);
      }
      const backUrlSuffix = returnQuery.toString()
        ? `?${returnQuery.toString()}`
        : '';

      const backUrls = {
        success: `${appUrl}/api/v1/payments/success${backUrlSuffix}`,
        failure: `${appUrl}/api/v1/payments/failure${backUrlSuffix}`,
        pending: `${appUrl}/api/v1/payments/pending${backUrlSuffix}`,
      };

      const body: Record<string, any> = {
        items,
        external_reference: orderId,
        back_urls: backUrls,
        statement_descriptor: 'DELIVERYPRO',
      };

      // MercadoPago rechaza auto_return y notification_url cuando apuntan a http://localhost
      if (this.isPublicHttpsUrl(backUrls.success)) {
        body.auto_return = 'approved';
      }
      if (this.isPublicHttpsUrl(webhookBaseUrl)) {
        body.notification_url = `${webhookBaseUrl}/api/v1/payments/webhook`;
      }

      const result = await preference.create({ body: body as any });

      const checkoutUrl = this.isSandboxToken
        ? result.sandbox_init_point || result.init_point
        : result.init_point || result.sandbox_init_point;

      if (!checkoutUrl) {
        throw new Error('MercadoPago no devolvió URL de pago');
      }

      return checkoutUrl;
    } catch (error) {
      const mpDetail =
        error instanceof Error
          ? error.message
          : typeof error === 'object' && error !== null
            ? JSON.stringify(error)
            : String(error);
      this.logger.error(
        `Error creating MercadoPago preference for order ${orderId}: ${mpDetail}`,
      );
      throw new InternalServerErrorException(
        'Error al inicializar el pago con MercadoPago',
      );
    }
  }

  async verifyPayment(
    paymentId: string,
    expectedOrderId?: string,
  ): Promise<{
    orderId: string;
    status: OrderStatus;
    paymentStatus: PaymentStatus;
    mpStatus: string;
    order: OrderDocument;
  }> {
    if (!this.client) {
      throw new InternalServerErrorException('MercadoPago is not configured');
    }

    try {
      const payment = new Payment(this.client);
      const result = await payment.get({ id: paymentId });

      const orderId = result.external_reference;
      if (!orderId) {
        throw new BadRequestException(
          'El pago en MercadoPago no tiene una orden asociada (external_reference).',
        );
      }

      if (expectedOrderId && orderId !== expectedOrderId) {
        throw new BadRequestException(
          'El ID de pago proporcionado no corresponde a esta orden.',
        );
      }

      const existingOrder = await this.orderModel.findById(orderId).exec();
      if (!existingOrder) {
        throw new BadRequestException(
          `Orden ${orderId} no encontrada para actualizar el pago.`,
        );
      }

      let newOrderStatus: OrderStatus = OrderStatus.PENDING;
      let newPaymentStatus: PaymentStatus = PaymentStatus.PENDING;

      switch (result.status) {
        case 'approved':
          newOrderStatus = OrderStatus.PAID;
          newPaymentStatus = PaymentStatus.PAID;
          break;
        case 'rejected':
        case 'cancelled':
          newOrderStatus = OrderStatus.FAILED;
          newPaymentStatus = PaymentStatus.FAILED;
          break;
        case 'in_process':
        case 'pending':
        default:
          newOrderStatus = OrderStatus.PENDING;
          newPaymentStatus = PaymentStatus.PENDING;
      }

      // Idempotencia: no retrocedemos una orden que ya avanzó después del pago,
      // ni sobrescribimos una orden ya PAID con el mismo resultado o CANCELLED con un rechazo tardío
      if (
        POST_PAYMENT_STATUSES.includes(existingOrder.status) ||
        (existingOrder.status === OrderStatus.PAID &&
          newOrderStatus === OrderStatus.PAID) ||
        (existingOrder.status === OrderStatus.CANCELLED &&
          newOrderStatus !== OrderStatus.PAID)
      ) {
        return {
          orderId,
          status: existingOrder.status,
          paymentStatus: existingOrder.paymentStatus ?? PaymentStatus.PAID,
          mpStatus: result.status || 'unknown',
          order: existingOrder,
        };
      }

      const updatePayload: Record<string, any> = {
        status: newOrderStatus,
        paymentStatus: newPaymentStatus,
        paymentId: result.id?.toString() || paymentId,
      };
      if (newPaymentStatus === PaymentStatus.PAID) {
        updatePayload.paidAt = existingOrder.paidAt ?? new Date();
      }

      const updatedOrder = await this.orderModel
        .findByIdAndUpdate(orderId, updatePayload, { new: true })
        .exec();

      if (!updatedOrder) {
        throw new BadRequestException(
          `Orden ${orderId} no encontrada al guardar el estado del pago.`,
        );
      }

      this.eventsGateway?.emitOrderStatusUpdate(
        updatedOrder.userId.toString(),
        updatedOrder,
      );

      if (
        newPaymentStatus === PaymentStatus.PAID &&
        !existingOrder.invoiceSentAt
      ) {
        void this.sendPaidInvoiceOnce(updatedOrder);
      }

      return {
        orderId,
        status: updatedOrder.status,
        paymentStatus: updatedOrder.paymentStatus,
        mpStatus: result.status || 'unknown',
        order: updatedOrder,
      };
    } catch (error) {
      if (error instanceof BadRequestException) {
        throw error;
      }
      this.logger.error(`Error verifying payment ${paymentId}`, error);
      throw new InternalServerErrorException(
        'Error verificando pago en MercadoPago',
      );
    }
  }

  private async sendPaidInvoiceOnce(order: OrderDocument): Promise<void> {
    if (!this.mailService || !this.usersService) return;
    const orderId = (order._id ?? '').toString();
    if (!orderId) return;

    try {
      if (typeof this.orderModel.findOneAndUpdate === 'function') {
        const claimed = await this.orderModel
          .findOneAndUpdate(
            { _id: orderId, invoiceSentAt: null },
            { $set: { invoiceSentAt: new Date() } },
            { new: true },
          )
          .exec();
        if (!claimed) return;
      }

      const customer = await this.usersService.findOne(order.userId.toString());
      if (!customer?.email) return;

      await this.mailService.sendOrderInvoiceEmail({
        to: customer.email,
        customerName: customer.name,
        customerPhone: customer.phone,
        orderId,
        items: (order.items ?? []).map((item) => ({
          name: item.name,
          quantity: item.quantity,
          price: item.price,
        })),
        subtotal:
          order.subtotal ?? Math.max(0, order.total - (order.deliveryFee ?? 0)),
        riderDiscount: order.riderDiscount,
        couponCode: order.couponCode,
        couponDiscount: order.couponDiscount,
        deliveryFee: order.deliveryFee,
        total: order.total,
        address: order.address,
        paymentMethod: order.paymentMethod,
        paymentStatus: order.paymentStatus,
        paymentId: order.paymentId,
        cashAmountGiven: order.cashAmountGiven,
        changeDue: order.changeDue,
        createdAt: (order as any).createdAt,
        paidAt: order.paidAt,
      });
    } catch (error) {
      this.logger.warn(
        `No se pudo enviar la factura por correo para la orden ${orderId}: ${(error as Error).message}`,
      );
    }
  }
}
