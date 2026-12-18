import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ConfigService } from '@nestjs/config';
import { Order, OrderDocument } from './schemas/order.schema';
import { Model } from 'mongoose';
import { CartService } from 'src/cart/cart.service';
import { PaymentsService } from 'src/payments/payments.service';
import { OrderStatus } from './order-status.enum';
import { PaymentMethod, PaymentStatus } from './payment-method.enum';
import { OrderPaginationDto } from './dto/order-pagination.dto';

import { MailService } from 'src/mail/mail.service';
import { NotificationsService } from 'src/notifications/notifications.service';
import { UsersService } from 'src/users/users.service';
import { CouponsService } from 'src/coupons/coupons.service';
import { ProductsService } from 'src/products/products.service';
import { Role } from 'src/auth/roles.enum';
import { normalizePhoneNumber } from 'src/common/utils/phone.util';
import { EventsGateway } from '../events/events/events.gateway';
import { QueuesService } from '../queues/queues.service';

export const RIDER_MONTHLY_DISCOUNT_LIMIT = 4;
export const RIDER_DISCOUNT_PERCENT = 10;
export const DEFAULT_DELIVERY_FEE = 5000;

export function getAllowedOrderTransitions(
  status: OrderStatus,
  paymentMethod: PaymentMethod = PaymentMethod.MERCADOPAGO,
): OrderStatus[] {
  if (
    status === OrderStatus.PENDING &&
    paymentMethod === PaymentMethod.CASH_ON_DELIVERY
  ) {
    // En contraentrega el local confirma y prepara primero; el cobro ocurre al entregar
    return [OrderStatus.CONFIRMED, OrderStatus.CANCELLED];
  }

  const validTransitions: Record<OrderStatus, OrderStatus[]> = {
    [OrderStatus.PENDING]: [OrderStatus.PAID, OrderStatus.CANCELLED],
    [OrderStatus.PAID]: [OrderStatus.CONFIRMED, OrderStatus.CANCELLED],
    [OrderStatus.CONFIRMED]: [
      OrderStatus.OUT_FOR_DELIVERY,
      OrderStatus.CANCELLED,
    ],
    // Compatibilidad retroactiva para pedidos históricos que hayan quedado en PREPARING
    [OrderStatus.PREPARING]: [
      OrderStatus.OUT_FOR_DELIVERY,
      OrderStatus.CANCELLED,
    ],
    [OrderStatus.OUT_FOR_DELIVERY]: [OrderStatus.DELIVERED],
    [OrderStatus.DELIVERED]: [],
    [OrderStatus.CANCELLED]: [],
    [OrderStatus.FAILED]: [OrderStatus.PENDING, OrderStatus.CANCELLED],
  };

  return validTransitions[status] ?? [];
}

@Injectable()
export class OrdersService {
  constructor(
    @InjectModel(Order.name) private orderModel: Model<OrderDocument>,
    private cartService: CartService,
    private paymentsService: PaymentsService,
    private usersService: UsersService,
    private mailService: MailService,
    private notificationsService: NotificationsService,
    private eventsGateway: EventsGateway,
    @Optional() private queuesService?: QueuesService,
    @Optional() private couponsService?: CouponsService,
    @Optional()
    @Inject(forwardRef(() => ProductsService))
    private productsService?: ProductsService,
    @Optional() private configService?: ConfigService,
  ) {}

  /**
   * Calcula la tarifa de domicilio vigente.
   * Por ahora usa una tarifa fija configurable mediante `DELIVERY_FEE` (default $5.000 COP);
   * recibe `address` y `subtotal` para evolucionar fácilmente a tarifas por zona/distancia.
   */
  calculateDeliveryFee(_address?: string, _subtotal?: number): number {
    const rawFee = this.configService?.get<string | number>('DELIVERY_FEE');
    if (rawFee === undefined || rawFee === null || rawFee === '') {
      return DEFAULT_DELIVERY_FEE;
    }
    const parsed = Number(rawFee);
    if (!Number.isFinite(parsed) || parsed < 0) {
      return DEFAULT_DELIVERY_FEE;
    }
    return Math.round(parsed);
  }

  getDeliveryFeeEstimate(address?: string, subtotal?: number) {
    return {
      deliveryFee: this.calculateDeliveryFee(address, subtotal),
      currency: 'COP' as const,
      pricingMode: 'FLAT' as const,
    };
  }

  async getRiderDiscountQuota(userId: string) {
    const base = {
      eligible: false,
      isRider: false,
      monthlyLimit: RIDER_MONTHLY_DISCOUNT_LIMIT,
      usedThisMonth: 0,
      remaining: 0,
      discountPercent: RIDER_DISCOUNT_PERCENT,
    };

    try {
      const user = await this.usersService.findOne(userId);
      if (user?.role !== 'DELIVERY') {
        return base;
      }

      const now = new Date();
      const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
      const usedThisMonth =
        (await this.orderModel.countDocuments({
          userId,
          createdAt: { $gte: startOfMonth },
          status: { $ne: OrderStatus.CANCELLED },
        })) ?? 0;

      const remaining = Math.max(
        0,
        RIDER_MONTHLY_DISCOUNT_LIMIT - usedThisMonth,
      );

      return {
        eligible: remaining > 0,
        isRider: true,
        monthlyLimit: RIDER_MONTHLY_DISCOUNT_LIMIT,
        usedThisMonth,
        remaining,
        discountPercent: RIDER_DISCOUNT_PERCENT,
      };
    } catch {
      return base;
    }
  }

  async createOrder(
    userId: string,
    address: string,
    couponCode?: string,
    paymentMethod: PaymentMethod = PaymentMethod.MERCADOPAGO,
    cashAmountGiven?: number,
  ) {
    const user = await this.usersService.findOne(userId);
    if (!user?.phone || !normalizePhoneNumber(user.phone)) {
      throw new BadRequestException({
        statusCode: 400,
        code: 'PHONE_REQUIRED',
        message:
          'Debes registrar un número de celular válido antes de realizar un pedido.',
      });
    }

    if (
      paymentMethod === PaymentMethod.MERCADOPAGO &&
      typeof this.paymentsService.isConfigured === 'function' &&
      !this.paymentsService.isConfigured()
    ) {
      throw new BadRequestException({
        statusCode: 400,
        code: 'MERCADOPAGO_UNAVAILABLE',
        message:
          'El pago en línea con MercadoPago no está disponible temporalmente. Por favor selecciona Efectivo Contraentrega.',
      });
    }

    const cart = await this.cartService.getActiveCart(userId);

    if (!cart.items.length) {
      throw new BadRequestException('Cart is empty');
    }

    const rawItems = cart.items.map((item: any) => ({
      productId: (item.productId._id || item.productId).toString(),
      name: item.productId.name || 'Producto',
      quantity: item.quantity,
      price: item.price,
      costPrice: Math.max(0, Number(item.productId?.costPrice ?? 0)),
    }));

    // Reservar stock atómicamente antes de cerrar el carrito
    let reservedSnapshots: Map<
      string,
      { productId: string; costPrice: number; remainingStock: number }
    > | null = null;

    if (this.productsService) {
      reservedSnapshots = await this.productsService.reserveStockForOrder(
        rawItems.map((i) => ({
          productId: i.productId,
          quantity: i.quantity,
          name: i.name,
        })),
      );
    }

    const orderItems = rawItems.map((item) => ({
      productId: item.productId,
      name: item.name,
      quantity: item.quantity,
      price: item.price,
      costPrice:
        reservedSnapshots?.get(item.productId)?.costPrice ?? item.costPrice,
    }));

    // Beneficio Socio Repartidor: 10% de descuento en los primeros 4 pedidos del mes
    const subtotal = cart.total;
    const riderQuota = await this.getRiderDiscountQuota(userId);
    const riderDiscount = riderQuota.eligible
      ? Math.round(subtotal * (RIDER_DISCOUNT_PERCENT / 100))
      : 0;

    // Cupón promocional real: se valida y redime en el backend antes de cerrar el carrito
    let appliedCouponCode: string | null = null;
    let couponDiscount = 0;
    const normalizedCouponCode = couponCode?.trim();

    try {
      if (normalizedCouponCode && this.couponsService) {
        const redeemed = await this.couponsService.redeemCoupon(
          userId,
          normalizedCouponCode,
          subtotal,
        );
        appliedCouponCode = redeemed.code;
        couponDiscount = redeemed.discountAmount;
      }

      const productsNetTotal = Math.max(
        0,
        Math.round(subtotal - riderDiscount - couponDiscount),
      );
      const deliveryFee = this.calculateDeliveryFee(address, subtotal);
      const finalTotal = Math.round(productsNetTotal + deliveryFee);

      let normalizedCashGiven: number | null = null;
      let changeDue = 0;

      if (
        paymentMethod === PaymentMethod.CASH_ON_DELIVERY &&
        cashAmountGiven !== undefined &&
        cashAmountGiven !== null
      ) {
        if (cashAmountGiven < finalTotal) {
          throw new BadRequestException(
            'El monto en efectivo con el que vas a pagar no puede ser menor al total del pedido.',
          );
        }
        normalizedCashGiven = Math.round(cashAmountGiven);
        changeDue = Math.round(normalizedCashGiven - finalTotal);
      }

      const totalCost = Math.round(
        orderItems.reduce(
          (sum, item) => sum + (item.costPrice ?? 0) * item.quantity,
          0,
        ),
      );
      // El domicilio se cobra aparte y no infla la ganancia neta de productos del local
      const netProfit = Math.round(productsNetTotal - totalCost);

      const order = new this.orderModel({
        userId,
        items: orderItems,
        subtotal,
        riderDiscount,
        couponCode: appliedCouponCode,
        couponDiscount,
        deliveryFee,
        total: finalTotal,
        totalCost,
        netProfit,
        address,
        paymentMethod,
        paymentStatus: PaymentStatus.PENDING,
        cashAmountGiven: normalizedCashGiven,
        changeDue,
      });

      cart.status = 'CHECKED_OUT';
      await cart.save();

      await this.cartService.getActiveCart(userId);

      return await order.save();
    } catch (error) {
      if (appliedCouponCode && this.couponsService) {
        await this.couponsService
          .releaseCoupon(userId, appliedCouponCode)
          .catch(() => undefined);
      }
      if (reservedSnapshots && this.productsService) {
        await this.productsService
          .restoreStockForOrder(
            rawItems.map((i) => ({
              productId: i.productId,
              quantity: i.quantity,
            })),
          )
          .catch(() => undefined);
      }
      throw error;
    }
  }

  async findMyOrders(userId: string, paginationDto: OrderPaginationDto) {
    const { page = 1, limit = 10, status, dateFrom, dateTo } = paginationDto;
    const skip = (page - 1) * limit;

    const filter: any = { userId };

    if (status) filter.status = status;
    if (dateFrom || dateTo) {
      filter.createdAt = {};
      if (dateFrom) filter.createdAt.$gte = new Date(dateFrom);
      if (dateTo) filter.createdAt.$lte = new Date(dateTo);
    }

    const orders = await this.orderModel
      .find(filter)
      .skip(skip)
      .limit(limit)
      .sort({ createdAt: -1 })
      .populate('items.productId');

    const total = await this.orderModel.countDocuments(filter);

    return {
      data: orders,
      meta: {
        total,
        page,
        lastPage: Math.ceil(total / limit),
      },
    };
  }

  async findAllOrders(paginationDto: OrderPaginationDto) {
    const { page = 1, limit = 10, status, dateFrom, dateTo } = paginationDto;

    const skip = (page - 1) * limit;

    const filter: any = {};

    if (status) filter.status = status;

    if (dateFrom || dateTo) {
      filter.createdAt = {};
      if (dateFrom) filter.createdAt.$gte = new Date(dateFrom);
      if (dateTo) filter.createdAt.$lte = new Date(dateTo);
    }

    const orders = await this.orderModel
      .find(filter)
      .skip(skip)
      .limit(limit)
      .sort({ createdAt: -1 })
      .populate('items.productId')
      .populate('userId', '-password')
      .populate('deliveryId', 'name email phone');

    const total = await this.orderModel.countDocuments(filter);

    return {
      data: orders,
      meta: {
        total,
        page,
        lastPage: Math.ceil(total / limit),
      },
    };
  }

  async findOne(orderId: string, user: any) {
    const order = await this.orderModel
      .findById(orderId)
      .populate('items.productId')
      .populate('userId', '-password');

    if (!order) {
      throw new NotFoundException('Order not found');
    }

    const orderUserId = ((order.userId as any)?._id ?? order.userId).toString();

    if (user.role !== 'ADMIN' && orderUserId !== user.userId) {
      throw new NotFoundException('Order not found');
    }

    return order;
  }

  async cancelOrderByClient(orderId: string, userId: string) {
    const order = await this.orderModel.findById(orderId);

    if (!order) throw new NotFoundException('Order not found');

    if (order.userId.toString() !== userId) {
      throw new NotFoundException('Order not found');
    }
    if (order.status !== OrderStatus.PENDING) {
      throw new BadRequestException(
        'Solo se pueden cancelar pedidos en estado PENDING',
      );
    }
    order.status = OrderStatus.CANCELLED;
    const saved = await order.save();

    if (this.productsService && order.items?.length) {
      try {
        await this.productsService.restoreStockForOrder(order.items);
      } catch {
        // No bloqueamos la cancelación si falla la reposición de stock
      }
    }

    if (order.couponCode && this.couponsService) {
      try {
        await this.couponsService.releaseCoupon(userId, order.couponCode);
      } catch {
        // No bloqueamos la cancelación si no se pudo liberar el cupón
      }
    }

    return saved;
  }

  async updateStatus(
    orderId: string,
    status: OrderStatus,
    deliveryId?: string,
    actor?: { userId?: string; role?: string },
  ) {
    const order = await this.orderModel.findById(orderId);

    if (!order) {
      throw new NotFoundException('Order not found');
    }

    const currentStatus = order.status;

    const allowedTransitions = getAllowedOrderTransitions(
      currentStatus,
      order.paymentMethod ?? PaymentMethod.MERCADOPAGO,
    );

    if (!allowedTransitions.includes(status)) {
      throw new BadRequestException(
        `Cannot change status from ${currentStatus} to ${status}`,
      );
    }

    if (deliveryId) {
      const rider = await this.usersService.findOne(deliveryId);
      if (
        !rider ||
        (rider.role !== Role.DELIVERY && rider.role !== Role.ADMIN)
      ) {
        throw new BadRequestException(
          'El repartidor seleccionado no existe o no tiene rol DELIVERY ni ADMIN.',
        );
      }
      order.deliveryId = deliveryId;
    }

    if (status === OrderStatus.OUT_FOR_DELIVERY && !order.deliveryId) {
      if (actor?.role === Role.ADMIN && actor?.userId) {
        // Permite que el Administrador se auto-asigne y despache el pedido directamente
        order.deliveryId = actor.userId;
      } else {
        throw new BadRequestException(
          'Debes asignar un repartidor (deliveryId) antes de marcar el pedido en camino (OUT_FOR_DELIVERY).',
        );
      }
    }

    order.status = status;

    if (status === OrderStatus.PAID) {
      order.paymentStatus = PaymentStatus.PAID;
      order.paidAt = order.paidAt ?? new Date();
    }

    if (
      status === OrderStatus.DELIVERED &&
      order.paymentMethod === PaymentMethod.CASH_ON_DELIVERY
    ) {
      order.paymentStatus = PaymentStatus.PAID;
      order.paidAt = order.paidAt ?? new Date();
    }

    const savedOrder = await order.save();

    if (
      status === OrderStatus.CANCELLED &&
      currentStatus !== OrderStatus.CANCELLED &&
      this.productsService &&
      order.items?.length
    ) {
      try {
        await this.productsService.restoreStockForOrder(order.items);
      } catch {
        // No bloqueamos la transición de estado si falla la reposición de stock
      }
    }

    // Enviar notificaciones (vía cola BullMQ si está disponible, o directo)
    try {
      const user = await this.usersService.findOne(order.userId.toString());
      if (user) {
        if (this.queuesService) {
          await this.queuesService.enqueueOrderStatusNotification({
            email: user.email,
            fcmTokens: user.fcmTokens,
            orderId,
            status,
          });
        } else {
          await this.mailService.sendOrderStatusEmail(
            user.email,
            orderId,
            status,
          );
          if (user.fcmTokens && user.fcmTokens.length > 0) {
            await this.notificationsService.sendOrderStatusPush(
              user.fcmTokens,
              orderId,
              status,
            );
          }
        }
      }
    } catch (error) {
      // No bloqueamos la actualización de la orden si falla la notificación
      console.error('Error enviando notificaciones', error);
    }

    // Emitir evento para actualizacion en tiempo real
    this.eventsGateway.emitOrderStatusUpdate(
      savedOrder.userId.toString(),
      savedOrder,
    );

    // Alertar al instante a repartidores conectados cuando un pedido es confirmado sin asignar
    if (
      (status === OrderStatus.CONFIRMED || status === OrderStatus.PREPARING) &&
      !savedOrder.deliveryId
    ) {
      this.eventsGateway.emitNewAvailableOrder?.(savedOrder);
    }

    // Si el Admin asigna y despacha directamente un pedido, retirarlo de las pantallas de otros repartidores
    if (status === OrderStatus.OUT_FOR_DELIVERY) {
      this.eventsGateway.emitOrderTaken?.(
        (savedOrder._id ?? orderId).toString(),
        savedOrder.deliveryId?.toString(),
      );
    }

    return savedOrder;
  }

  async payOrder(
    orderId: string,
    userId: string,
    options?: { platform?: 'web' | 'mobile'; returnUrl?: string },
  ) {
    const order = await this.findOne(orderId, { userId, role: 'USER' });

    if (order.paymentMethod === PaymentMethod.CASH_ON_DELIVERY) {
      throw new BadRequestException(
        'Este pedido es contraentrega en efectivo y se paga al repartidor al recibirlo.',
      );
    }

    if (
      order.status !== OrderStatus.PENDING &&
      order.status !== OrderStatus.FAILED
    ) {
      throw new BadRequestException(
        'Solo se pueden pagar pedidos en estado PENDING o FAILED',
      );
    }

    const paymentUrl =
      options?.platform || options?.returnUrl
        ? await this.paymentsService.createPreference(order, orderId, options)
        : await this.paymentsService.createPreference(order, orderId);

    order.paymentUrl = paymentUrl;
    await order.save();

    return { paymentUrl };
  }

  async switchPaymentMethod(
    orderId: string,
    userId: string,
    paymentMethod: PaymentMethod,
    cashAmountGiven?: number,
  ) {
    const order = await this.orderModel.findById(orderId);
    if (!order) {
      throw new NotFoundException('Order not found');
    }

    if (order.userId.toString() !== userId) {
      throw new NotFoundException('Order not found');
    }

    if (
      order.status !== OrderStatus.PENDING &&
      order.status !== OrderStatus.FAILED
    ) {
      throw new BadRequestException(
        'Solo puedes cambiar el método de pago de pedidos en estado PENDING o FAILED.',
      );
    }

    if (
      paymentMethod === PaymentMethod.MERCADOPAGO &&
      typeof this.paymentsService.isConfigured === 'function' &&
      !this.paymentsService.isConfigured()
    ) {
      throw new BadRequestException(
        'El pago en línea con MercadoPago no está disponible temporalmente.',
      );
    }

    if (paymentMethod === PaymentMethod.CASH_ON_DELIVERY) {
      let normalizedCashGiven: number | null = null;
      let changeDue = 0;

      if (cashAmountGiven !== undefined && cashAmountGiven !== null) {
        if (cashAmountGiven < order.total) {
          throw new BadRequestException(
            'El monto en efectivo con el que vas a pagar no puede ser menor al total del pedido.',
          );
        }
        normalizedCashGiven = Math.round(cashAmountGiven);
        changeDue = Math.round(normalizedCashGiven - order.total);
      }

      order.paymentMethod = PaymentMethod.CASH_ON_DELIVERY;
      order.status = OrderStatus.PENDING;
      order.paymentStatus = PaymentStatus.PENDING;
      order.cashAmountGiven = normalizedCashGiven;
      order.changeDue = changeDue;
      order.paymentUrl = undefined;
    } else {
      order.paymentMethod = PaymentMethod.MERCADOPAGO;
      order.status = OrderStatus.PENDING;
      order.paymentStatus = PaymentStatus.PENDING;
      order.cashAmountGiven = null;
      order.changeDue = 0;
    }

    const saved = await order.save();
    this.eventsGateway.emitOrderStatusUpdate(saved.userId.toString(), saved);
    return saved;
  }

  async verifyOrderPayment(orderId: string, user: any, paymentId: string) {
    const order = await this.findOne(orderId, user);

    if (order.paymentMethod === PaymentMethod.CASH_ON_DELIVERY) {
      throw new BadRequestException(
        'Los pedidos contraentrega en efectivo no se verifican con MercadoPago.',
      );
    }

    return this.paymentsService.verifyPayment(paymentId, orderId);
  }
}
