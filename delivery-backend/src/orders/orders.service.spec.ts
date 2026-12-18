import { Test, TestingModule } from '@nestjs/testing';
import { OrdersService } from './orders.service';
import { getModelToken } from '@nestjs/mongoose';
import { Order } from './schemas/order.schema';
import { CartService } from 'src/cart/cart.service';
import { PaymentsService } from 'src/payments/payments.service';
import { UsersService } from 'src/users/users.service';
import { MailService } from 'src/mail/mail.service';
import { NotificationsService } from 'src/notifications/notifications.service';
import { CouponsService } from 'src/coupons/coupons.service';
import { ProductsService } from 'src/products/products.service';
import { EventsGateway } from '../events/events/events.gateway';
import {
  BadRequestException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { OrderStatus } from './order-status.enum';
import { PaymentMethod, PaymentStatus } from './payment-method.enum';

// ── Helpers ──────────────────────────────────────────────────────────────────

const mockUserId = '64a000000000000000000001';
const mockOrderId = '64a000000000000000000099';

const mockCartItems = [
  {
    productId: { _id: '64a000000000000000000010', name: 'Pizza' },
    quantity: 2,
    price: 15000,
  },
];

const mockCart = {
  items: mockCartItems,
  total: 30000,
  status: 'ACTIVE',
  save: jest.fn().mockResolvedValue(true),
};

const mockOrder = {
  _id: mockOrderId,
  userId: mockUserId,
  items: [],
  total: 30000,
  address: 'Calle 123',
  status: OrderStatus.PENDING,
  createdAt: new Date(),
  save: jest
    .fn()
    .mockResolvedValue({ _id: mockOrderId, status: OrderStatus.PENDING }),
};

// ── Mock del Modelo Mongoose ──────────────────────────────────────────────────

const mockOrderModel = {
  find: jest.fn(),
  findById: jest.fn(),
  findOneAndUpdate: jest.fn(),
  findByIdAndUpdate: jest.fn(),
  countDocuments: jest.fn(),
  // constructor para 'new this.orderModel(...)'
  prototype: { save: jest.fn() },
};

function MockOrderModel(data: any) {
  return { ...data, save: jest.fn().mockResolvedValue(data) };
}
Object.assign(MockOrderModel, mockOrderModel);

const mockCartService = {
  getActiveCart: jest.fn().mockResolvedValue(mockCart),
};

const mockUsersService = {
  findOne: jest.fn().mockResolvedValue({
    email: 'test@test.com',
    role: 'CLIENT',
    phone: '+573001234567',
    fcmTokens: [],
  }),
};

const mockCouponsService = {
  redeemCoupon: jest.fn(),
  releaseCoupon: jest.fn(),
};

const mockProductsService = {
  reserveStockForOrder: jest.fn(),
  restoreStockForOrder: jest.fn(),
};

const mockPaymentsService = {
  createPreference: jest.fn(),
  verifyPayment: jest.fn(),
};

const mockMailService = {
  sendOrderStatusEmail: jest.fn().mockResolvedValue(undefined),
  sendOrderInvoiceEmail: jest.fn().mockResolvedValue({
    sent: true,
    invoiceNumber: 'DP-000099',
    provider: 'smtp',
  }),
  generateInvoicePdfBuffer: jest.fn().mockResolvedValue({
    buffer: Buffer.from('%PDF-1.3 mock'),
    filename: 'Factura-DP-000099.pdf',
    invoiceNumber: 'DP-000099',
  }),
  buildSignedInvoicePdfUrl: jest
    .fn()
    .mockReturnValue(
      'https://api.deliveryproo.com/api/v1/orders/64a000000000000000000099/invoice-pdf/public?exp=9999999999&sig=abc',
    ),
  verifySignedInvoicePdf: jest.fn().mockReturnValue(true),
};

// ── Suite ─────────────────────────────────────────────────────────────────────

describe('OrdersService', () => {
  let service: OrdersService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        OrdersService,
        { provide: getModelToken(Order.name), useValue: MockOrderModel },
        { provide: CartService, useValue: mockCartService },
        {
          provide: PaymentsService,
          useValue: mockPaymentsService,
        },
        {
          provide: UsersService,
          useValue: mockUsersService,
        },
        { provide: MailService, useValue: mockMailService },
        {
          provide: NotificationsService,
          useValue: { sendOrderStatusPush: jest.fn() },
        },
        {
          provide: EventsGateway,
          useValue: { emitOrderStatusUpdate: jest.fn() },
        },
        {
          provide: CouponsService,
          useValue: mockCouponsService,
        },
        {
          provide: ProductsService,
          useValue: mockProductsService,
        },
      ],
    }).compile();

    service = module.get<OrdersService>(OrdersService);
    jest.clearAllMocks();
    mockUsersService.findOne.mockResolvedValue({
      email: 'test@test.com',
      role: 'CLIENT',
      phone: '+573001234567',
      fcmTokens: [],
    });
    mockProductsService.reserveStockForOrder.mockResolvedValue(
      new Map([
        [
          '64a000000000000000000010',
          {
            productId: '64a000000000000000000010',
            costPrice: 9000,
            remainingStock: 8,
          },
        ],
      ]),
    );
    mockProductsService.restoreStockForOrder.mockResolvedValue(undefined);
    mockOrderModel.findOneAndUpdate.mockResolvedValue({
      ...mockOrder,
      invoiceSentAt: new Date(),
    });
    mockOrderModel.findByIdAndUpdate.mockResolvedValue({
      ...mockOrder,
      invoiceSentAt: new Date(),
    });
    mockMailService.sendOrderStatusEmail.mockResolvedValue(undefined);
    mockMailService.sendOrderInvoiceEmail.mockResolvedValue({
      sent: true,
      invoiceNumber: 'DP-000099',
      provider: 'smtp',
    });
    mockMailService.generateInvoicePdfBuffer.mockResolvedValue({
      buffer: Buffer.from('%PDF-1.3 mock'),
      filename: 'Factura-DP-000099.pdf',
      invoiceNumber: 'DP-000099',
    });
    mockMailService.buildSignedInvoicePdfUrl.mockReturnValue(
      'https://api.deliveryproo.com/api/v1/orders/64a000000000000000000099/invoice-pdf/public?exp=9999999999&sig=abc',
    );
    mockMailService.verifySignedInvoicePdf.mockReturnValue(true);
  });

  // ── createOrder ─────────────────────────────────────────────────────────────

  describe('createOrder', () => {
    it('debe crear el pedido, reservar stock, guardar costPrice y calcular ganancia real', async () => {
      mockCartService.getActiveCart.mockResolvedValue({ ...mockCart });

      const result = await service.createOrder(mockUserId, 'Calle 123');

      expect(mockCartService.getActiveCart).toHaveBeenCalledWith(mockUserId);
      expect(mockProductsService.reserveStockForOrder).toHaveBeenCalledWith([
        {
          productId: '64a000000000000000000010',
          quantity: 2,
          name: 'Pizza',
        },
      ]);
      expect(result).toBeDefined();
      expect((result as any).deliveryFee).toBe(0);
      expect((result as any).total).toBe(30000);
      expect((result as any).totalCost).toBe(18000);
      expect((result as any).netProfit).toBe(12000);
      expect((result as any).items[0].costPrice).toBe(9000);
    });

    it('debe restaurar el stock si falla la redención de cupón después de reservar', async () => {
      mockCartService.getActiveCart.mockResolvedValue({ ...mockCart });
      mockCouponsService.redeemCoupon.mockRejectedValueOnce(
        new BadRequestException('Cupón inválido'),
      );

      await expect(
        service.createOrder(mockUserId, 'Calle 123', 'INVALIDO'),
      ).rejects.toThrow(BadRequestException);

      expect(mockProductsService.restoreStockForOrder).toHaveBeenCalledWith([
        { productId: '64a000000000000000000010', quantity: 2 },
      ]);
    });

    it('debe rechazar createOrder con PHONE_REQUIRED si el usuario no tiene número de celular registrado', async () => {
      mockUsersService.findOne.mockResolvedValueOnce({
        email: 'google-user@gmail.com',
        role: 'CLIENT',
        phone: undefined,
      });

      await expect(
        service.createOrder(mockUserId, 'Calle 123'),
      ).rejects.toThrow(BadRequestException);
    });

    it('debe lanzar BadRequestException si el carrito está vacío', async () => {
      mockCartService.getActiveCart.mockResolvedValue({
        items: [],
        total: 0,
        save: jest.fn(),
      });

      await expect(
        service.createOrder(mockUserId, 'Calle 123'),
      ).rejects.toThrow(BadRequestException);
    });

    it('debe aplicar y persistir el cupón promocional en la orden creada', async () => {
      mockCartService.getActiveCart.mockResolvedValue({ ...mockCart });
      mockCouponsService.redeemCoupon.mockResolvedValue({
        code: 'BIENVENIDA20',
        discountAmount: 6000,
        finalTotal: 24000,
      });

      const result = await service.createOrder(
        mockUserId,
        'Calle 123',
        'bienvenida20',
      );

      expect(mockCouponsService.redeemCoupon).toHaveBeenCalledWith(
        mockUserId,
        'bienvenida20',
        30000,
      );
      expect(result.couponCode).toBe('BIENVENIDA20');
      expect(result.couponDiscount).toBe(6000);
      expect(result.deliveryFee).toBe(0);
      expect(result.total).toBe(24000);
      expect(result.netProfit).toBe(6000);
    });

    it('debe retornar la tarifa de domicilio base por defecto ($0 COP)', () => {
      expect(service.getDeliveryFeeEstimate()).toEqual({
        deliveryFee: 0,
        currency: 'COP',
        pricingMode: 'FLAT',
      });
    });

    it('debe consultar el cupo mensual de descuento del repartidor respetando el tope de 4 pedidos', async () => {
      mockUsersService.findOne.mockResolvedValue({
        _id: mockUserId,
        role: 'DELIVERY',
      });
      mockOrderModel.countDocuments.mockResolvedValueOnce(4);

      const exhausted = await service.getRiderDiscountQuota(mockUserId);
      expect(exhausted).toEqual(
        expect.objectContaining({
          isRider: true,
          eligible: false,
          usedThisMonth: 4,
          remaining: 0,
        }),
      );

      mockOrderModel.countDocuments.mockResolvedValueOnce(2);
      const available = await service.getRiderDiscountQuota(mockUserId);
      expect(available).toEqual(
        expect.objectContaining({
          isRider: true,
          eligible: true,
          usedThisMonth: 2,
          remaining: 2,
        }),
      );
    });
  });

  // ── findMyOrders ────────────────────────────────────────────────────────────

  describe('findMyOrders', () => {
    it('debe retornar pedidos paginados del usuario', async () => {
      const mockQuery = {
        skip: jest.fn().mockReturnThis(),
        limit: jest.fn().mockReturnThis(),
        sort: jest.fn().mockReturnThis(),
        populate: jest.fn().mockResolvedValue([mockOrder]),
      };
      mockOrderModel.find.mockReturnValue(mockQuery);
      mockOrderModel.countDocuments.mockResolvedValue(1);

      const result = await service.findMyOrders(mockUserId, {
        page: 1,
        limit: 10,
      });

      expect(result.data).toBeDefined();
      expect(result.meta.total).toBe(1);
      expect(result.meta.page).toBe(1);
      expect(result.meta.lastPage).toBe(1);
    });

    it('debe filtrar por status si se proporciona', async () => {
      const mockQuery = {
        skip: jest.fn().mockReturnThis(),
        limit: jest.fn().mockReturnThis(),
        sort: jest.fn().mockReturnThis(),
        populate: jest.fn().mockResolvedValue([]),
      };
      mockOrderModel.find.mockReturnValue(mockQuery);
      mockOrderModel.countDocuments.mockResolvedValue(0);

      const result = await service.findMyOrders(mockUserId, {
        status: OrderStatus.CANCELLED,
      });

      expect(mockOrderModel.find).toHaveBeenCalledWith(
        expect.objectContaining({ status: OrderStatus.CANCELLED }),
      );
      expect(result.meta.total).toBe(0);
    });
  });

  // ── findOne ─────────────────────────────────────────────────────────────────

  describe('findOne', () => {
    const populatedOrder = {
      ...mockOrder,
      userId: { _id: { toString: () => mockUserId } },
    };
    const populateChain = {
      populate: jest.fn().mockReturnThis(),
    };

    it('debe retornar el pedido si el usuario es el dueño', async () => {
      populateChain.populate
        .mockReturnValueOnce(populateChain)
        .mockResolvedValueOnce(populatedOrder);
      mockOrderModel.findById.mockReturnValue(populateChain);

      const user = { role: 'CLIENT', userId: mockUserId };
      const result = await service.findOne(mockOrderId, user);

      expect(result).toEqual(populatedOrder);
    });

    it('debe retornar el pedido si el usuario es ADMIN', async () => {
      populateChain.populate
        .mockReturnValueOnce(populateChain)
        .mockResolvedValueOnce(populatedOrder);
      mockOrderModel.findById.mockReturnValue(populateChain);

      const adminUser = { role: 'ADMIN', userId: 'otro-id' };
      const result = await service.findOne(mockOrderId, adminUser);

      expect(result).toEqual(populatedOrder);
    });

    it('debe lanzar NotFoundException si el pedido no existe', async () => {
      populateChain.populate
        .mockReturnValueOnce(populateChain)
        .mockResolvedValueOnce(null);
      mockOrderModel.findById.mockReturnValue(populateChain);

      await expect(
        service.findOne(mockOrderId, { role: 'CLIENT', userId: mockUserId }),
      ).rejects.toThrow(NotFoundException);
    });

    it('debe lanzar NotFoundException si el usuario no es el dueño', async () => {
      const otherOrder = {
        ...populatedOrder,
        userId: { _id: { toString: () => 'otro-user-id' } },
      };
      populateChain.populate
        .mockReturnValueOnce(populateChain)
        .mockResolvedValueOnce(otherOrder);
      mockOrderModel.findById.mockReturnValue(populateChain);

      await expect(
        service.findOne(mockOrderId, { role: 'CLIENT', userId: mockUserId }),
      ).rejects.toThrow(NotFoundException);
    });
  });

  // ── cancelOrderByClient ──────────────────────────────────────────────────────

  describe('cancelOrderByClient', () => {
    it('debe cancelar el pedido si está en PENDING y el usuario es el dueño (restaurando stock)', async () => {
      const order = {
        ...mockOrder,
        items: [{ productId: '64a000000000000000000010', quantity: 2 }],
        userId: { toString: () => mockUserId },
      };
      mockOrderModel.findById.mockResolvedValue(order);

      await service.cancelOrderByClient(mockOrderId, mockUserId);

      expect(order.status).toBe(OrderStatus.CANCELLED);
      expect(order.save).toHaveBeenCalled();
      expect(mockProductsService.restoreStockForOrder).toHaveBeenCalledWith(
        order.items,
      );
    });

    it('debe lanzar BadRequestException si el pedido no está en PENDING', async () => {
      const order = {
        ...mockOrder,
        status: OrderStatus.CONFIRMED,
        userId: { toString: () => mockUserId },
      };
      mockOrderModel.findById.mockResolvedValue(order);

      await expect(
        service.cancelOrderByClient(mockOrderId, mockUserId),
      ).rejects.toThrow(BadRequestException);
    });

    it('debe lanzar NotFoundException si el usuario no es el dueño', async () => {
      const order = { ...mockOrder, userId: { toString: () => 'otro-user' } };
      mockOrderModel.findById.mockResolvedValue(order);

      await expect(
        service.cancelOrderByClient(mockOrderId, mockUserId),
      ).rejects.toThrow(NotFoundException);
    });
  });

  // ── updateStatus ─────────────────────────────────────────────────────────────

  describe('updateStatus (ADMIN)', () => {
    it('debe actualizar el estado con una transición válida', async () => {
      const order = {
        ...mockOrder,
        status: OrderStatus.PENDING,
        save: jest
          .fn()
          .mockResolvedValue({ ...mockOrder, status: OrderStatus.PAID }),
      };
      mockOrderModel.findById.mockResolvedValue(order);

      await service.updateStatus(mockOrderId, OrderStatus.PAID);

      expect(order.status).toBe(OrderStatus.PAID);
      expect(order.save).toHaveBeenCalled();
    });

    it('debe lanzar BadRequestException con una transición inválida', async () => {
      const order = {
        ...mockOrder,
        status: OrderStatus.DELIVERED,
        save: jest.fn(),
      };
      mockOrderModel.findById.mockResolvedValue(order);

      await expect(
        service.updateStatus(mockOrderId, OrderStatus.PENDING),
      ).rejects.toThrow(BadRequestException);
    });

    it('debe lanzar NotFoundException si el pedido no existe', async () => {
      mockOrderModel.findById.mockResolvedValue(null);

      await expect(
        service.updateStatus(mockOrderId, OrderStatus.CONFIRMED),
      ).rejects.toThrow(NotFoundException);
    });

    it('debe rechazar pasar de PREPARING a OUT_FOR_DELIVERY sin repartidor asignado', async () => {
      const order = {
        ...mockOrder,
        status: OrderStatus.PREPARING,
        deliveryId: undefined,
        save: jest.fn(),
      };
      mockOrderModel.findById.mockResolvedValue(order);

      await expect(
        service.updateStatus(mockOrderId, OrderStatus.OUT_FOR_DELIVERY),
      ).rejects.toThrow(BadRequestException);
      expect(order.save).not.toHaveBeenCalled();
    });

    it('debe rechazar asignar un usuario que no tenga rol DELIVERY', async () => {
      const order = {
        ...mockOrder,
        status: OrderStatus.PREPARING,
        deliveryId: undefined,
        save: jest.fn(),
      };
      mockOrderModel.findById.mockResolvedValue(order);
      mockUsersService.findOne.mockResolvedValueOnce({
        _id: '64a000000000000000000055',
        role: 'CLIENT',
      });

      await expect(
        service.updateStatus(
          mockOrderId,
          OrderStatus.OUT_FOR_DELIVERY,
          '64a000000000000000000055',
        ),
      ).rejects.toThrow(BadRequestException);
      expect(order.save).not.toHaveBeenCalled();
    });

    it('debe asignar repartidor DELIVERY válido y permitir pasar a OUT_FOR_DELIVERY', async () => {
      const riderId = '64a000000000000000000077';
      const order = {
        ...mockOrder,
        status: OrderStatus.PREPARING,
        deliveryId: undefined as string | undefined,
        save: jest.fn().mockImplementation(function (this: any) {
          return Promise.resolve({
            ...this,
            userId: mockUserId,
          });
        }),
      };
      mockOrderModel.findById.mockResolvedValue(order);
      mockUsersService.findOne
        .mockResolvedValueOnce({ _id: riderId, role: 'DELIVERY' })
        .mockResolvedValueOnce({
          email: 'client@test.com',
          role: 'CLIENT',
          fcmTokens: [],
        });

      await service.updateStatus(
        mockOrderId,
        OrderStatus.OUT_FOR_DELIVERY,
        riderId,
      );

      expect(order.deliveryId).toBe(riderId);
      expect(order.status).toBe(OrderStatus.OUT_FOR_DELIVERY);
      expect(order.save).toHaveBeenCalled();
    });

    it('permite pasar directamente de CONFIRMED a OUT_FOR_DELIVERY sin etapa de cocina', async () => {
      const riderId = '64a000000000000000000077';
      const order = {
        ...mockOrder,
        status: OrderStatus.CONFIRMED,
        deliveryId: undefined as string | undefined,
        save: jest.fn().mockImplementation(function (this: any) {
          return Promise.resolve({
            ...this,
            userId: mockUserId,
          });
        }),
      };
      mockOrderModel.findById.mockResolvedValueOnce(order);
      mockUsersService.findOne
        .mockResolvedValueOnce({ _id: riderId, role: 'DELIVERY' })
        .mockResolvedValueOnce({
          email: 'client@test.com',
          role: 'CLIENT',
          fcmTokens: [],
        });

      await service.updateStatus(
        mockOrderId,
        OrderStatus.OUT_FOR_DELIVERY,
        riderId,
      );

      expect(order.deliveryId).toBe(riderId);
      expect(order.status).toBe(OrderStatus.OUT_FOR_DELIVERY);
      expect(order.save).toHaveBeenCalled();
    });

    it('permite confirmar directamente (PENDING -> CONFIRMED) un pedido contraentrega en efectivo', async () => {
      const order = {
        ...mockOrder,
        status: OrderStatus.PENDING,
        paymentMethod: PaymentMethod.CASH_ON_DELIVERY,
        paymentStatus: PaymentStatus.PENDING,
        save: jest.fn().mockImplementation(function (this: any) {
          return Promise.resolve({ ...this, userId: mockUserId });
        }),
      };
      mockOrderModel.findById.mockResolvedValueOnce(order);

      await service.updateStatus(mockOrderId, OrderStatus.CONFIRMED);

      expect(order.status).toBe(OrderStatus.CONFIRMED);
      expect(order.paymentStatus).toBe(PaymentStatus.PENDING);
    });

    it('permite al ADMIN auto-despachar un pedido a OUT_FOR_DELIVERY sin repartidor externo y asignar un deliveryId con rol ADMIN', async () => {
      const adminId = '64a000000000000000000088';
      const order = {
        ...mockOrder,
        status: OrderStatus.CONFIRMED,
        deliveryId: undefined as string | undefined,
        save: jest.fn().mockImplementation(function (this: any) {
          return Promise.resolve({
            ...this,
            userId: mockUserId,
          });
        }),
      };
      mockOrderModel.findById.mockResolvedValueOnce(order);

      await service.updateStatus(
        mockOrderId,
        OrderStatus.OUT_FOR_DELIVERY,
        undefined,
        { userId: adminId, role: 'ADMIN' },
      );

      expect(order.deliveryId).toBe(adminId);
      expect(order.status).toBe(OrderStatus.OUT_FOR_DELIVERY);
      expect(order.save).toHaveBeenCalled();

      const orderExplicitAdmin = {
        ...mockOrder,
        status: OrderStatus.CONFIRMED,
        deliveryId: undefined as string | undefined,
        save: jest.fn().mockImplementation(function (this: any) {
          return Promise.resolve({
            ...this,
            userId: mockUserId,
          });
        }),
      };
      mockOrderModel.findById.mockResolvedValueOnce(orderExplicitAdmin);
      mockUsersService.findOne
        .mockResolvedValueOnce({ _id: adminId, role: 'ADMIN' })
        .mockResolvedValueOnce({
          email: 'client@test.com',
          role: 'CLIENT',
          fcmTokens: [],
        });

      await service.updateStatus(
        mockOrderId,
        OrderStatus.OUT_FOR_DELIVERY,
        adminId,
      );

      expect(orderExplicitAdmin.deliveryId).toBe(adminId);
      expect(orderExplicitAdmin.status).toBe(OrderStatus.OUT_FOR_DELIVERY);
    });

    it('permite cambiar una orden PENDING/FAILED de MercadoPago a CASH_ON_DELIVERY con cálculo de vueltas', async () => {
      const order = {
        ...mockOrder,
        userId: { toString: () => mockUserId },
        total: 35000,
        status: OrderStatus.FAILED,
        paymentMethod: PaymentMethod.MERCADOPAGO,
        paymentStatus: PaymentStatus.FAILED,
        paymentUrl: 'https://mp.test/checkout',
        cashAmountGiven: null as number | null,
        changeDue: 0,
        save: jest.fn().mockImplementation(function (this: any) {
          return Promise.resolve(this);
        }),
      };
      mockOrderModel.findById.mockResolvedValueOnce(order);

      const switched = await service.switchPaymentMethod(
        mockOrderId,
        mockUserId,
        PaymentMethod.CASH_ON_DELIVERY,
        50000,
      );

      expect(switched.paymentMethod).toBe(PaymentMethod.CASH_ON_DELIVERY);
      expect(switched.status).toBe(OrderStatus.PENDING);
      expect(switched.paymentStatus).toBe(PaymentStatus.PENDING);
      expect(switched.cashAmountGiven).toBe(50000);
      expect(switched.changeDue).toBe(15000);
      expect(switched.paymentUrl).toBeUndefined();
    });

    it('marca paymentStatus = PAID y paidAt al entregar un pedido contraentrega en efectivo y envía factura por correo', async () => {
      const order = {
        ...mockOrder,
        status: OrderStatus.OUT_FOR_DELIVERY,
        paymentMethod: PaymentMethod.CASH_ON_DELIVERY,
        paymentStatus: PaymentStatus.PENDING,
        paidAt: null as Date | null,
        invoiceSentAt: null as Date | null,
        save: jest.fn().mockImplementation(function (this: any) {
          return Promise.resolve({ ...this, userId: mockUserId });
        }),
      };
      mockOrderModel.findById.mockResolvedValueOnce(order);

      await service.updateStatus(mockOrderId, OrderStatus.DELIVERED);

      expect(order.status).toBe(OrderStatus.DELIVERED);
      expect(order.paymentStatus).toBe(PaymentStatus.PAID);
      expect(order.paidAt).toBeInstanceOf(Date);
      expect(mockOrderModel.findOneAndUpdate).toHaveBeenCalledWith(
        { _id: mockOrderId, invoiceSentAt: null },
        expect.objectContaining({
          $set: expect.objectContaining({ invoiceSentAt: expect.any(Date) }),
        }),
        { new: true },
      );
      expect(mockMailService.sendOrderInvoiceEmail).toHaveBeenCalledWith(
        expect.objectContaining({
          to: 'test@test.com',
          orderId: mockOrderId,
          paymentMethod: PaymentMethod.CASH_ON_DELIVERY,
          paymentStatus: PaymentStatus.PAID,
        }),
      );
    });

    it('libera el cupón y restaura el stock cuando el ADMIN cancela una orden con cupón aplicado', async () => {
      const order = {
        ...mockOrder,
        status: OrderStatus.CONFIRMED,
        items: [{ productId: '64a000000000000000000010', quantity: 2 }],
        couponCode: 'BIENVENIDA20',
        userId: { toString: () => mockUserId },
        save: jest.fn().mockImplementation(function (this: any) {
          return Promise.resolve(this);
        }),
      };
      mockOrderModel.findById.mockResolvedValueOnce(order);

      await service.updateStatus(mockOrderId, OrderStatus.CANCELLED);

      expect(order.status).toBe(OrderStatus.CANCELLED);
      expect(mockProductsService.restoreStockForOrder).toHaveBeenCalledWith(
        order.items,
      );
      expect(mockCouponsService.releaseCoupon).toHaveBeenCalledWith(
        mockUserId,
        'BIENVENIDA20',
      );
    });
  });

  // ── Pago en Efectivo Contraentrega & PayOrder ─────────────────────────────

  describe('CASH_ON_DELIVERY & payOrder', () => {
    it('crea pedido en efectivo calculando cashAmountGiven y changeDue', async () => {
      mockCartService.getActiveCart.mockResolvedValue({ ...mockCart });

      const result: any = await service.createOrder(
        mockUserId,
        'Calle 123',
        undefined,
        PaymentMethod.CASH_ON_DELIVERY,
        50000,
      );

      expect(result.paymentMethod).toBe(PaymentMethod.CASH_ON_DELIVERY);
      expect(result.paymentStatus).toBe(PaymentStatus.PENDING);
      expect(result.deliveryFee).toBe(0);
      expect(result.total).toBe(30000);
      expect(result.cashAmountGiven).toBe(50000);
      expect(result.changeDue).toBe(20000);
      expect(mockMailService.sendOrderInvoiceEmail).toHaveBeenCalledWith(
        expect.objectContaining({
          to: 'test@test.com',
          paymentMethod: PaymentMethod.CASH_ON_DELIVERY,
          paymentStatus: PaymentStatus.PENDING,
          cashAmountGiven: 50000,
          changeDue: 20000,
        }),
      );
    });

    it('rechaza pedido en efectivo si cashAmountGiven no alcanza a cubrir productos + domicilio y restaura stock', async () => {
      mockCartService.getActiveCart.mockResolvedValue({ ...mockCart });

      await expect(
        service.createOrder(
          mockUserId,
          'Calle 123',
          undefined,
          PaymentMethod.CASH_ON_DELIVERY,
          20000,
        ),
      ).rejects.toThrow(BadRequestException);

      expect(mockProductsService.restoreStockForOrder).toHaveBeenCalledWith([
        { productId: '64a000000000000000000010', quantity: 2 },
      ]);
    });

    it('rechaza payOrder con MercadoPago si el pedido es CASH_ON_DELIVERY', async () => {
      const cashOrder = {
        ...mockOrder,
        paymentMethod: PaymentMethod.CASH_ON_DELIVERY,
        userId: { _id: { toString: () => mockUserId } },
      };
      const chain = { populate: jest.fn().mockReturnThis() };
      chain.populate
        .mockReturnValueOnce(chain)
        .mockResolvedValueOnce(cashOrder);
      mockOrderModel.findById.mockReturnValueOnce(chain);

      await expect(service.payOrder(mockOrderId, mockUserId)).rejects.toThrow(
        BadRequestException,
      );
    });

    it('genera paymentUrl en payOrder con opciones móviles y rechaza estados no pagables', async () => {
      const saveMock = jest.fn().mockResolvedValue(true);
      const mpOrder = {
        ...mockOrder,
        status: OrderStatus.PENDING,
        paymentMethod: PaymentMethod.MERCADOPAGO,
        userId: { _id: { toString: () => mockUserId } },
        save: saveMock,
      };
      const chain1 = { populate: jest.fn().mockReturnThis() };
      chain1.populate
        .mockReturnValueOnce(chain1)
        .mockResolvedValueOnce(mpOrder);
      mockOrderModel.findById.mockReturnValueOnce(chain1);
      mockPaymentsService.createPreference.mockResolvedValueOnce(
        'https://sandbox.mercadopago.com/checkout',
      );

      const res = await service.payOrder(mockOrderId, mockUserId, {
        platform: 'mobile',
        returnUrl: 'deliverypro://payments',
      });

      expect(res).toEqual({
        paymentUrl: 'https://sandbox.mercadopago.com/checkout',
      });
      expect(mockPaymentsService.createPreference).toHaveBeenCalledWith(
        mpOrder,
        mockOrderId,
        { platform: 'mobile', returnUrl: 'deliverypro://payments' },
      );
      expect(saveMock).toHaveBeenCalled();

      const paidOrder = {
        ...mockOrder,
        status: OrderStatus.DELIVERED,
        paymentMethod: PaymentMethod.MERCADOPAGO,
        userId: { _id: { toString: () => mockUserId } },
      };
      const chain2 = { populate: jest.fn().mockReturnThis() };
      chain2.populate
        .mockReturnValueOnce(chain2)
        .mockResolvedValueOnce(paidOrder);
      mockOrderModel.findById.mockReturnValueOnce(chain2);

      await expect(service.payOrder(mockOrderId, mockUserId)).rejects.toThrow(
        BadRequestException,
      );
    });

    it('verifyOrderPayment delega en PaymentsService y rechaza pedidos contraentrega', async () => {
      const mpOrder = {
        ...mockOrder,
        paymentMethod: PaymentMethod.MERCADOPAGO,
        userId: { _id: { toString: () => mockUserId } },
      };
      const chain1 = { populate: jest.fn().mockReturnThis() };
      chain1.populate
        .mockReturnValueOnce(chain1)
        .mockResolvedValueOnce(mpOrder);
      mockOrderModel.findById.mockReturnValueOnce(chain1);
      mockPaymentsService.verifyPayment.mockResolvedValueOnce({
        status: OrderStatus.PAID,
      });

      const verified = await service.verifyOrderPayment(
        mockOrderId,
        { userId: mockUserId, role: 'CLIENT' },
        '998877',
      );
      expect(verified.status).toBe(OrderStatus.PAID);

      const cashOrder = {
        ...mockOrder,
        paymentMethod: PaymentMethod.CASH_ON_DELIVERY,
        userId: { _id: { toString: () => mockUserId } },
      };
      const chain2 = { populate: jest.fn().mockReturnThis() };
      chain2.populate
        .mockReturnValueOnce(chain2)
        .mockResolvedValueOnce(cashOrder);
      mockOrderModel.findById.mockReturnValueOnce(chain2);

      await expect(
        service.verifyOrderPayment(
          mockOrderId,
          { userId: mockUserId, role: 'CLIENT' },
          '998877',
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('findAllOrders aplica filtros de estado y fechas y getDeliveryFeeEstimate retorna COP FLAT', async () => {
      const chain = {
        skip: jest.fn().mockReturnThis(),
        limit: jest.fn().mockReturnThis(),
        sort: jest.fn().mockReturnThis(),
        populate: jest.fn().mockReturnThis(),
      };
      chain.populate
        .mockReturnValueOnce(chain)
        .mockReturnValueOnce(chain)
        .mockResolvedValueOnce([mockOrder]);
      mockOrderModel.find.mockReturnValueOnce(chain);
      mockOrderModel.countDocuments.mockResolvedValueOnce(1);

      const res = await service.findAllOrders({
        page: 1,
        limit: 10,
        status: OrderStatus.CONFIRMED,
        dateFrom: '2026-11-01',
        dateTo: '2026-12-01',
      });

      expect(res.data).toHaveLength(1);
      expect(service.getDeliveryFeeEstimate('Calle 1', 20000)).toEqual({
        deliveryFee: 0,
        currency: 'COP',
        pricingMode: 'FLAT',
      });
    });

    it('sendOrderInvoice envía la factura al correo del comprador y marca invoiceSentAt', async () => {
      const populatedOrder = {
        ...mockOrder,
        items: [{ name: 'Pizza', quantity: 2, price: 15000 }],
        subtotal: 30000,
        deliveryFee: 5000,
        total: 35000,
        paymentMethod: PaymentMethod.MERCADOPAGO,
        paymentStatus: PaymentStatus.PAID,
        userId: {
          _id: { toString: () => mockUserId },
          name: 'Mateo Comprador',
          email: 'comprador@deliveryproo.com',
          phone: '+573001234567',
        },
      };
      const chain = { populate: jest.fn().mockReturnThis() };
      chain.populate
        .mockReturnValueOnce(chain)
        .mockResolvedValueOnce(populatedOrder);
      mockOrderModel.findById.mockReturnValueOnce(chain);

      const res = await service.sendOrderInvoice(mockOrderId, {
        userId: mockUserId,
        role: 'CLIENT',
      });

      expect(res).toEqual({
        sent: true,
        to: 'comprador@deliveryproo.com',
        invoiceNumber: 'DP-000099',
        provider: 'smtp',
      });
      expect(mockMailService.sendOrderInvoiceEmail).toHaveBeenCalledWith(
        expect.objectContaining({
          to: 'comprador@deliveryproo.com',
          customerName: 'Mateo Comprador',
          orderId: mockOrderId,
          total: 35000,
        }),
      );
      expect(mockOrderModel.findByIdAndUpdate).toHaveBeenCalledWith(
        mockOrderId,
        expect.objectContaining({ invoiceSentAt: expect.any(Date) }),
      );
    });

    it('getOrderInvoicePdf, getOrderInvoicePdfLink y getPublicOrderInvoicePdf generan PDF y validan firma HMAC', async () => {
      const populatedOrder = {
        ...mockOrder,
        items: [{ name: 'Pizza', quantity: 2, price: 15000 }],
        subtotal: 30000,
        deliveryFee: 5000,
        total: 35000,
        paymentMethod: PaymentMethod.MERCADOPAGO,
        paymentStatus: PaymentStatus.PAID,
        userId: {
          _id: { toString: () => mockUserId },
          name: 'Restaurante Demo',
          email: 'caja@restaurante.com',
        },
      };
      const buildChain = () => {
        const c = { populate: jest.fn().mockReturnThis() };
        c.populate.mockReturnValueOnce(c).mockResolvedValueOnce(populatedOrder);
        return c;
      };

      mockOrderModel.findById.mockReturnValueOnce(buildChain());
      const pdfRes = await service.getOrderInvoicePdf(mockOrderId, {
        userId: mockUserId,
        role: 'CLIENT',
      });
      expect(pdfRes.filename).toBe('Factura-DP-000099.pdf');
      expect(Buffer.isBuffer(pdfRes.buffer)).toBe(true);

      mockOrderModel.findById.mockReturnValueOnce(buildChain());
      const linkRes = await service.getOrderInvoicePdfLink(
        mockOrderId,
        {
          userId: mockUserId,
          role: 'CLIENT',
        },
        false,
        'pos80',
      );
      expect(linkRes.url).toContain('/invoice-pdf/public?');
      expect(linkRes.filename).toBe('Tirilla-POS-80mm-DP-000099.pdf');
      expect(linkRes.format).toBe('pos80');

      mockMailService.verifySignedInvoicePdf.mockReturnValueOnce(false);
      await expect(
        service.getPublicOrderInvoicePdf(mockOrderId, '123', 'bad-sig'),
      ).rejects.toThrow(UnauthorizedException);

      mockMailService.verifySignedInvoicePdf.mockReturnValueOnce(true);
      mockOrderModel.findById.mockReturnValueOnce(buildChain());
      const publicPdf = await service.getPublicOrderInvoicePdf(
        mockOrderId,
        '9999999999',
        'valid-sig',
      );
      expect(publicPdf.invoiceNumber).toBe('DP-000099');
    });
  });
});
