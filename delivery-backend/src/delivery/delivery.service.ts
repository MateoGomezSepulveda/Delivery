import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  DeliveryProfile,
  DeliveryProfileDocument,
  DeliveryProfileStatus,
} from './schemas/delivery-profile.schema';
import { Order, OrderDocument } from 'src/orders/schemas/order.schema';
import { OrderStatus } from 'src/orders/order-status.enum';
import { PaymentMethod, PaymentStatus } from 'src/orders/payment-method.enum';
import { CreateDeliveryProfileDto } from './dto/create-delivery-profile.dto';
import { UpdateLocationDto } from './dto/update-location.dto';
import { UpdateAvailabilityDto } from './dto/update-availability.dto';
import { EventsGateway } from '../events/events/events.gateway';
import { UsersService } from 'src/users/users.service';
import { MailService } from 'src/mail/mail.service';
import { Role } from 'src/auth/roles.enum';
import { DEFAULT_DELIVERY_FEE } from 'src/orders/orders.service';

export function calculateRiderEarning(deliveryFee?: number | null): number {
  if (
    typeof deliveryFee === 'number' &&
    Number.isFinite(deliveryFee) &&
    deliveryFee > 0
  ) {
    return Math.round(deliveryFee);
  }
  // Respaldo retrocompatible solo para pedidos históricos sin deliveryFee guardado
  return DEFAULT_DELIVERY_FEE;
}

@Injectable()
export class DeliveryService implements OnModuleInit {
  constructor(
    @InjectModel(DeliveryProfile.name)
    private deliveryProfileModel: Model<DeliveryProfileDocument>,
    @InjectModel(Order.name)
    private orderModel: Model<OrderDocument>,
    private eventsGateway: EventsGateway,
    @Optional() private usersService?: UsersService,
    @Optional() private configService?: ConfigService,
    @Optional() private mailService?: MailService,
  ) {}

  isRiderApplicationsEnabled(): boolean {
    const raw = this.configService?.get<boolean | string>(
      'RIDER_APPLICATIONS_ENABLED',
    );
    if (typeof raw === 'boolean') return raw;
    if (typeof raw === 'string') {
      return raw.trim().toLowerCase() === 'true';
    }
    return false;
  }

  async onModuleInit() {
    if (process.env.NODE_ENV === 'test') return;
    try {
      // Perfiles creados antes del flujo de aprobación pasan como APPROVED para no bloquear riders existentes
      await this.deliveryProfileModel.updateMany(
        { status: { $exists: false } },
        { $set: { status: DeliveryProfileStatus.APPROVED } },
      );
    } catch {
      // Ignorar si la colección aún no está lista
    }
  }

  /**
   * Crear solicitud de repartidor en estado PENDING (requiere aprobación de ADMIN para promover a DELIVERY).
   * Si el usuario ya tiene rol DELIVERY (asignado por Admin), su perfil nace APPROVED.
   * Si tenía una solicitud REJECTED, le permite volver a postularse.
   */
  async createProfile(userId: string, dto: CreateDeliveryProfileDto) {
    const user = this.usersService
      ? await this.usersService.findOne(userId)
      : null;

    if (user?.role !== Role.DELIVERY && !this.isRiderApplicationsEnabled()) {
      throw new ForbiddenException({
        statusCode: 403,
        code: 'RIDER_APPLICATIONS_DISABLED',
        message:
          'Las postulaciones públicas para repartidores están temporalmente cerradas. Pronto habilitaremos nuevas convocatorias.',
      });
    }

    const existing = await this.deliveryProfileModel.findOne({ userId });
    const normalizedPlate =
      (dto.licensePlate ?? dto.plate ?? '').trim() || undefined;

    const normalizedPhone = dto.phone?.trim() || user?.phone || undefined;

    if (existing) {
      if (existing.status === DeliveryProfileStatus.REJECTED) {
        existing.vehicleType = dto.vehicleType;
        existing.plate = normalizedPlate;
        existing.licensePlate = normalizedPlate;
        existing.phone = normalizedPhone;
        existing.status = DeliveryProfileStatus.PENDING;
        existing.rejectionReason = undefined;
        existing.isAvailable = false;
        return existing.save();
      }
      throw new ConflictException(
        'Ya tienes una solicitud o perfil de repartidor registrado.',
      );
    }

    const initialStatus =
      user?.role === Role.DELIVERY
        ? DeliveryProfileStatus.APPROVED
        : DeliveryProfileStatus.PENDING;

    return this.deliveryProfileModel.create({
      vehicleType: dto.vehicleType,
      plate: normalizedPlate,
      licensePlate: normalizedPlate,
      phone: normalizedPhone,
      status: initialStatus,
      isAvailable: false,
      userId,
    });
  }

  // Listar solicitudes / perfiles de repartidor (Admin)
  async listProfiles(status?: string) {
    const filter: Record<string, unknown> = {};
    if (
      status &&
      Object.values(DeliveryProfileStatus).includes(
        status as DeliveryProfileStatus,
      )
    ) {
      filter.status = status;
    }

    return this.deliveryProfileModel
      .find(filter)
      .populate('userId', 'name email phone role avatarUrl isEmailVerified')
      .sort({ createdAt: -1 });
  }

  // Aprobar o rechazar solicitud de repartidor (Admin)
  async reviewProfileStatus(
    profileId: string,
    status: DeliveryProfileStatus.APPROVED | DeliveryProfileStatus.REJECTED,
    rejectionReason?: string,
  ) {
    const profile = await this.deliveryProfileModel.findById(profileId);
    if (!profile) {
      throw new NotFoundException('Solicitud de repartidor no encontrada.');
    }

    profile.status = status;
    profile.reviewedAt = new Date();

    const targetUserId = profile.userId.toString();

    if (status === DeliveryProfileStatus.APPROVED) {
      profile.rejectionReason = undefined;
      if (this.usersService) {
        const user = await this.usersService.findOne(targetUserId);
        if (user && user.role === Role.CLIENT) {
          await this.usersService.changeRole(targetUserId, Role.DELIVERY);
        }
      }
    } else {
      profile.isAvailable = false;
      profile.rejectionReason = rejectionReason?.trim() || undefined;
      if (this.usersService) {
        const user = await this.usersService.findOne(targetUserId);
        if (user && user.role === Role.DELIVERY) {
          await this.usersService.changeRole(targetUserId, Role.CLIENT);
        }
      }
    }

    await profile.save();

    const populated = await this.deliveryProfileModel
      .findById(profile._id)
      .populate('userId', 'name email phone role avatarUrl isEmailVerified');

    return populated ?? profile;
  }

  // Ver mi perfil o estado de solicitud
  async getMyProfile(userId: string) {
    const profile = await this.deliveryProfileModel.findOne({ userId });
    if (!profile)
      throw new NotFoundException('Perfil de repartidor no encontrado.');
    return profile;
  }

  // Actualizar disponibilidad (estoy trabajando hoy o no)
  async updateAvailability(userId: string, dto: UpdateAvailabilityDto) {
    const profile = await this.deliveryProfileModel.findOne({ userId });
    if (!profile) {
      throw new NotFoundException('Perfil de repartidor no encontrado.');
    }
    if (
      dto.isAvailable &&
      profile.status &&
      profile.status !== DeliveryProfileStatus.APPROVED
    ) {
      throw new BadRequestException(
        'Tu solicitud de repartidor debe ser aprobada por un administrador antes de ponerte disponible.',
      );
    }

    return this.deliveryProfileModel.findOneAndUpdate(
      { userId },
      { isAvailable: dto.isAvailable },
      { new: true },
    );
  }

  // Actualizar ubicación GPS en tiempo real
  async updateLocation(userId: string, dto: UpdateLocationDto) {
    const profile = await this.deliveryProfileModel.findOneAndUpdate(
      { userId },
      { currentLocation: { lat: dto.lat, lng: dto.lng } },
      { new: true },
    );

    // Notificar en vivo a los clientes con pedidos en camino de este repartidor
    const activeOrders = await this.orderModel.find({
      deliveryId: userId,
      status: OrderStatus.OUT_FOR_DELIVERY,
    });
    for (const order of activeOrders) {
      this.eventsGateway.emitDeliveryLocationUpdate(order.userId.toString(), {
        orderId: order._id.toString(),
        lat: dto.lat,
        lng: dto.lng,
      });
    }

    return profile;
  }

  // Ver pedidos disponibles para recoger (confirmados o legado PREPARING) incluyendo teléfono del cliente
  async getAvailableOrders() {
    return this.orderModel
      .find({
        status: { $in: [OrderStatus.CONFIRMED, OrderStatus.PREPARING] },
        deliveryId: null,
      })
      .populate('userId', 'name email phone')
      .sort({ createdAt: 1 }); // El más antiguo primero
  }

  // Pedidos que el repartidor tiene actualmente en camino (incluyendo teléfono del cliente)
  async getActiveOrders(userId: string) {
    return this.orderModel
      .find({ deliveryId: userId, status: OrderStatus.OUT_FOR_DELIVERY })
      .populate('userId', 'name email phone')
      .sort({ updatedAt: -1 });
  }

  // Aceptar un pedido (valida que el repartidor esté aprobado y Disponible / Online)
  async acceptOrder(userId: string, orderId: string) {
    const profile = await this.deliveryProfileModel.findOne({ userId });
    if (!profile) {
      throw new BadRequestException(
        'Debes registrar tu perfil de repartidor antes de aceptar pedidos.',
      );
    }
    if (profile.status && profile.status !== DeliveryProfileStatus.APPROVED) {
      throw new BadRequestException(
        'Tu cuenta de repartidor aún está pendiente de aprobación por el administrador.',
      );
    }
    if (!profile.isAvailable) {
      throw new BadRequestException(
        'Debes activar tu estado a Disponible para aceptar pedidos',
      );
    }

    const order = await this.orderModel.findById(orderId);
    if (!order) throw new NotFoundException('Pedido no encontrado.');
    if (
      order.status !== OrderStatus.CONFIRMED &&
      order.status !== OrderStatus.PREPARING
    )
      throw new BadRequestException(
        'Este pedido no está disponible para recoger.',
      );
    if (order.deliveryId)
      throw new BadRequestException(
        'Este pedido ya fue tomado por otro repartidor.',
      );

    const updated = await this.orderModel.findOneAndUpdate(
      {
        _id: orderId,
        status: { $in: [OrderStatus.CONFIRMED, OrderStatus.PREPARING] },
        deliveryId: null,
      },
      { deliveryId: userId, status: OrderStatus.OUT_FOR_DELIVERY },
      { new: true },
    );

    if (!updated) {
      throw new BadRequestException(
        'Este pedido ya fue tomado por otro repartidor.',
      );
    }

    this.eventsGateway.emitOrderStatusUpdate(
      updated.userId.toString(),
      updated,
    );
    this.eventsGateway.emitOrderTaken?.(updated._id.toString(), userId);

    return updated;
  }

  // Marcar pedido como entregado
  async deliverOrder(userId: string, orderId: string) {
    const order = await this.orderModel.findById(orderId);
    if (!order) throw new NotFoundException('Pedido no encontrado.');
    if (order.deliveryId?.toString() !== userId)
      throw new BadRequestException('Este pedido no te pertenece.');
    if (order.status !== OrderStatus.OUT_FOR_DELIVERY)
      throw new BadRequestException('Este pedido no está en camino.');

    const updateFields: Record<string, any> = {
      status: OrderStatus.DELIVERED,
    };
    if (order.paymentMethod === PaymentMethod.CASH_ON_DELIVERY) {
      updateFields.paymentStatus = PaymentStatus.PAID;
      updateFields.paidAt = order.paidAt ?? new Date();
    }

    const updated = await this.orderModel.findByIdAndUpdate(
      orderId,
      updateFields,
      { new: true },
    );
    if (updated) {
      this.eventsGateway.emitOrderStatusUpdate(
        updated.userId.toString(),
        updated,
      );

      if (
        updated.paymentMethod === PaymentMethod.CASH_ON_DELIVERY &&
        !order.invoiceSentAt &&
        this.mailService &&
        this.usersService
      ) {
        void (async () => {
          try {
            const customer = await this.usersService!.findOne(
              updated.userId.toString(),
            );
            if (!customer?.email) return;
            await this.mailService!.sendOrderInvoiceEmail({
              to: customer.email,
              customerName: customer.name,
              customerPhone: customer.phone,
              orderId: (updated._id ?? orderId).toString(),
              items: (updated.items ?? []).map((item) => ({
                name: item.name,
                quantity: item.quantity,
                price: item.price,
              })),
              subtotal:
                updated.subtotal ??
                Math.max(0, updated.total - (updated.deliveryFee ?? 0)),
              riderDiscount: updated.riderDiscount,
              couponCode: updated.couponCode,
              couponDiscount: updated.couponDiscount,
              deliveryFee: updated.deliveryFee,
              total: updated.total,
              address: updated.address,
              paymentMethod: updated.paymentMethod,
              paymentStatus: updated.paymentStatus,
              cashAmountGiven: updated.cashAmountGiven,
              changeDue: updated.changeDue,
              createdAt: (updated as any).createdAt,
              paidAt: updated.paidAt,
            });
            await this.orderModel
              .findByIdAndUpdate(orderId, { invoiceSentAt: new Date() })
              .catch(() => undefined);
          } catch {
            // No bloqueamos la entrega si falla el correo
          }
        })();
      }
    }
    return updated;
  }

  // Mis estadísticas completas como repartidor (entregas, hoy y ganancias solo por costo de envío)
  async getMyStats(userId: string) {
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    const [deliveredOrders, inProgress] = await Promise.all([
      this.orderModel
        .find({
          deliveryId: userId,
          status: OrderStatus.DELIVERED,
        })
        .select('deliveryFee updatedAt createdAt')
        .lean(),
      this.orderModel.countDocuments({
        deliveryId: userId,
        status: OrderStatus.OUT_FOR_DELIVERY,
      }),
    ]);

    const list = Array.isArray(deliveredOrders) ? deliveredOrders : [];
    const delivered = list.length;
    let deliveredToday = 0;
    let estimatedEarnings = 0;
    let todayEarnings = 0;

    for (const order of list as Array<{
      deliveryFee?: number;
      updatedAt?: Date;
      createdAt?: Date;
    }>) {
      const shippingEarning = calculateRiderEarning(order.deliveryFee);
      estimatedEarnings += shippingEarning;
      const completedAt = order.updatedAt ?? order.createdAt;
      if (completedAt && new Date(completedAt) >= startOfToday) {
        deliveredToday += 1;
        todayEarnings += shippingEarning;
      }
    }

    return {
      delivered,
      inProgress,
      deliveredToday,
      todayEarnings: Math.round(todayEarnings),
      estimatedEarnings: Math.round(estimatedEarnings),
    };
  }

  // Historial paginado de entregas completadas del repartidor
  async getOrderHistory(userId: string, page = 1, limit = 10) {
    const safePage = Math.max(1, Number(page) || 1);
    const safeLimit = Math.min(50, Math.max(1, Number(limit) || 10));
    const skip = (safePage - 1) * safeLimit;

    const filter = {
      deliveryId: userId,
      status: OrderStatus.DELIVERED,
    };

    const [orders, total] = await Promise.all([
      this.orderModel
        .find(filter)
        .populate('userId', 'name email phone')
        .sort({ updatedAt: -1 })
        .skip(skip)
        .limit(safeLimit),
      this.orderModel.countDocuments(filter),
    ]);

    const enriched = orders.map((order: any) => {
      const plain =
        typeof order.toObject === 'function' ? order.toObject() : order;
      const shippingFee = calculateRiderEarning(plain.deliveryFee);
      return {
        ...plain,
        deliveryFee: shippingFee,
        riderEarning: shippingFee,
      };
    });

    return {
      data: enriched,
      meta: {
        total,
        page: safePage,
        lastPage: Math.max(1, Math.ceil(total / safeLimit)),
      },
    };
  }
}
