import * as crypto from 'crypto';
import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { getModelToken } from '@nestjs/mongoose';
import {
  BadRequestException,
  InternalServerErrorException,
} from '@nestjs/common';
import { PaymentsService } from './payments.service';
import { Order } from '../orders/schemas/order.schema';
import { OrderStatus } from '../orders/order-status.enum';
import { PaymentStatus } from '../orders/payment-method.enum';
import { EventsGateway } from '../events/events/events.gateway';
import { MailService } from '../mail/mail.service';
import { UsersService } from '../users/users.service';

const mockPreferenceCreate = jest.fn();
const mockPaymentGet = jest.fn();

jest.mock('mercadopago', () => ({
  MercadoPagoConfig: jest.fn().mockImplementation(() => ({})),
  Preference: jest.fn().mockImplementation(() => ({
    create: mockPreferenceCreate,
  })),
  Payment: jest.fn().mockImplementation(() => ({
    get: mockPaymentGet,
  })),
}));

describe('PaymentsService', () => {
  let service: PaymentsService;

  const mockOrderModel = {
    findById: jest.fn(),
    findByIdAndUpdate: jest.fn(),
    findOneAndUpdate: jest.fn(),
  };

  const mockEventsGateway = {
    emitOrderStatusUpdate: jest.fn(),
  };

  const mockMailService = {
    sendOrderInvoiceEmail: jest.fn().mockResolvedValue({
      sent: true,
      invoiceNumber: 'DP-000001',
      provider: 'smtp',
    }),
  };

  const mockUsersService = {
    findOne: jest.fn().mockResolvedValue({
      _id: 'user-1',
      name: 'Cliente Prueba',
      email: 'cliente@deliveryproo.com',
      phone: '+573001112233',
    }),
  };

  const buildModule = async (
    env: Record<string, string | undefined>,
    withInvoiceServices = false,
  ) => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PaymentsService,
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn((key: string) => env[key]),
          },
        },
        { provide: getModelToken(Order.name), useValue: mockOrderModel },
        { provide: EventsGateway, useValue: mockEventsGateway },
        ...(withInvoiceServices
          ? [
              { provide: MailService, useValue: mockMailService },
              { provide: UsersService, useValue: mockUsersService },
            ]
          : []),
      ],
    }).compile();

    return module.get<PaymentsService>(PaymentsService);
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    service = await buildModule({
      MERCADOPAGO_ACCESS_TOKEN: 'TEST-1234567890',
      APP_URL: 'http://localhost:3000',
    });
  });

  describe('createPreference', () => {
    const sampleOrder: any = {
      items: [
        {
          productId: 'prod-1',
          name: 'Whisky Old Parr 750ml',
          quantity: 1,
          price: 120000,
        },
      ],
      total: 120000,
    };

    it('omite auto_return y notification_url en localhost y usa sandbox_init_point con token TEST-', async () => {
      mockPreferenceCreate.mockResolvedValueOnce({
        init_point: 'https://www.mercadopago.com.co/checkout/v1/redirect?id=1',
        sandbox_init_point:
          'https://sandbox.mercadopago.com.co/checkout/v1/redirect?id=1',
      });

      const url = await service.createPreference(sampleOrder, 'order-123');

      expect(url).toBe(
        'https://sandbox.mercadopago.com.co/checkout/v1/redirect?id=1',
      );
      const sentBody = mockPreferenceCreate.mock.calls[0][0].body;
      expect(sentBody.external_reference).toBe('order-123');
      expect(sentBody.auto_return).toBeUndefined();
      expect(sentBody.notification_url).toBeUndefined();
    });

    it('incluye auto_return y notification_url cuando APP_URL es HTTPS pública y usa init_point en producción', async () => {
      service = await buildModule({
        MERCADOPAGO_ACCESS_TOKEN: 'APP_USR-99999999',
        APP_URL: 'https://api.deliverypro.co',
      });
      mockPreferenceCreate.mockResolvedValueOnce({
        init_point: 'https://www.mercadopago.com.co/checkout/v1/redirect?id=2',
        sandbox_init_point:
          'https://sandbox.mercadopago.com.co/checkout/v1/redirect?id=2',
      });

      const url = await service.createPreference(sampleOrder, 'order-999');

      expect(url).toBe(
        'https://www.mercadopago.com.co/checkout/v1/redirect?id=2',
      );
      const sentBody = mockPreferenceCreate.mock.calls[0][0].body;
      expect(sentBody.auto_return).toBe('approved');
      expect(sentBody.notification_url).toBe(
        'https://api.deliverypro.co/api/v1/payments/webhook',
      );
    });

    it('incluye un ítem de Costo de domicilio cuando la orden tiene deliveryFee sin descuentos', async () => {
      mockPreferenceCreate.mockResolvedValueOnce({
        sandbox_init_point:
          'https://sandbox.mercadopago.com.co/checkout/v1/redirect?id=3',
      });

      const orderWithFee: any = {
        ...sampleOrder,
        deliveryFee: 5000,
        total: 125000,
      };

      await service.createPreference(orderWithFee, 'order-fee-1');

      const sentBody = mockPreferenceCreate.mock.calls[0][0].body;
      expect(sentBody.items).toHaveLength(2);
      expect(sentBody.items[1]).toEqual(
        expect.objectContaining({
          id: 'delivery-fee',
          title: 'Costo de domicilio',
          quantity: 1,
          unit_price: 5000,
          currency_id: 'COP',
        }),
      );
    });

    it('cobra el total exacto (productos - descuento + domicilio) cuando hay cupón aplicado', async () => {
      mockPreferenceCreate.mockResolvedValueOnce({
        sandbox_init_point:
          'https://sandbox.mercadopago.com.co/checkout/v1/redirect?id=4',
      });

      const discountedOrderWithFee: any = {
        ...sampleOrder,
        couponCode: 'PROMO10',
        couponDiscount: 12000,
        deliveryFee: 5000,
        total: 113000,
      };

      await service.createPreference(discountedOrderWithFee, 'order-fee-2');

      const sentBody = mockPreferenceCreate.mock.calls[0][0].body;
      expect(sentBody.items).toHaveLength(1);
      expect(sentBody.items[0].unit_price).toBe(113000);
      expect(sentBody.items[0].title).toContain('Cupón PROMO10');
    });

    it('lanza InternalServerErrorException si MercadoPago no está configurado', async () => {
      service = await buildModule({});
      await expect(
        service.createPreference(sampleOrder, 'order-123'),
      ).rejects.toThrow(InternalServerErrorException);
    });

    it('agrega parámetros de retorno móvil (platform=mobile y returnUrl autorizada) en back_urls', async () => {
      mockPreferenceCreate.mockResolvedValueOnce({
        sandbox_init_point:
          'https://sandbox.mercadopago.com.co/checkout/v1/redirect?id=5',
      });

      await service.createPreference(sampleOrder, 'order-mobile-1', {
        platform: 'mobile',
        returnUrl: 'deliverypro://payments',
      });

      const sentBody = mockPreferenceCreate.mock.calls[0][0].body;
      expect(sentBody.back_urls.success).toContain('platform=mobile');
      expect(sentBody.back_urls.success).toContain(
        encodeURIComponent('deliverypro://payments'),
      );
    });

    it('ignora returnUrl maliciosa no autorizada en createPreference (anti open-redirect)', async () => {
      mockPreferenceCreate.mockResolvedValueOnce({
        sandbox_init_point:
          'https://sandbox.mercadopago.com.co/checkout/v1/redirect?id=6',
      });

      await service.createPreference(sampleOrder, 'order-mobile-2', {
        platform: 'mobile',
        returnUrl: 'https://evil.example.com/phish',
      });

      const sentBody = mockPreferenceCreate.mock.calls[0][0].body;
      expect(sentBody.back_urls.success).toContain('platform=mobile');
      expect(sentBody.back_urls.success).not.toContain('evil.example.com');
    });
    it('extrae correctamente el ObjectId cuando items[].productId viene populado como documento Mongoose', async () => {
      mockPreferenceCreate.mockResolvedValueOnce({
        sandbox_init_point:
          'https://sandbox.mercadopago.com.co/checkout/v1/redirect?id=7',
      });

      const populatedOrder: any = {
        items: [
          {
            productId: {
              _id: '673a00000000000000000011',
              name: 'Aguardiente Antioqueño',
              description: 'Descripción muy larga '.repeat(40),
              toString: () => '{ _id: "673a...", description: "MUY LARGO" }',
            },
            name: 'Aguardiente Antioqueño',
            quantity: 2,
            price: 45000.4,
          },
        ],
        deliveryFee: 5000,
        total: 95001,
      };

      await service.createPreference(populatedOrder, 'order-pop-1');

      const sentBody = mockPreferenceCreate.mock.calls[0][0].body;
      expect(sentBody.items[0].id).toBe('673a00000000000000000011');
      expect(sentBody.items[0].unit_price).toBe(45000);
      expect(sentBody.statement_descriptor).toBe('DELIVERYPRO');
    });

    it('reporta configuración dinámica de métodos de pago según el token activo', async () => {
      expect(service.isConfigured()).toBe(true);
      expect(service.getPaymentMethodsConfig()).toEqual({
        mercadopago: { enabled: true, mode: 'sandbox' },
        cashOnDelivery: { enabled: true },
      });

      const prodService = await buildModule({
        MERCADOPAGO_ACCESS_TOKEN: 'APP_USR-live-token',
      });
      expect(prodService.getPaymentMethodsConfig()).toEqual({
        mercadopago: { enabled: true, mode: 'production' },
        cashOnDelivery: { enabled: true },
      });

      const disabledService = await buildModule({});
      expect(disabledService.isConfigured()).toBe(false);
      expect(disabledService.getPaymentMethodsConfig()).toEqual({
        mercadopago: { enabled: false, mode: 'disabled' },
        cashOnDelivery: { enabled: true },
      });
    });

    it('verifica correctamente la firma HMAC-SHA256 de Webhooks cuando MERCADOPAGO_WEBHOOK_SECRET está configurado', async () => {
      const secret = 'whsec_test_12345';
      const signedService = await buildModule({
        MERCADOPAGO_ACCESS_TOKEN: 'APP_USR-live',
        MERCADOPAGO_WEBHOOK_SECRET: secret,
      });

      const ts = '1734500000';
      const reqId = 'req-abc-123';
      const dataId = '99887766';
      const manifest = `id:${dataId};request-id:${reqId};ts:${ts};`;
      const validHash = crypto
        .createHmac('sha256', secret)
        .update(manifest)
        .digest('hex');

      expect(
        signedService.verifyWebhookSignature({
          xSignature: `ts=${ts},v1=${validHash}`,
          xRequestId: reqId,
          dataId,
        }),
      ).toBe(true);

      expect(
        signedService.verifyWebhookSignature({
          xSignature: `ts=${ts},v1=deadbeef`,
          xRequestId: reqId,
          dataId,
        }),
      ).toBe(false);

      expect(
        signedService.verifyWebhookSignature({
          xRequestId: reqId,
          dataId,
        }),
      ).toBe(false);
    });
  });

  describe('verifyPayment', () => {
    it('aprueba la orden, actualiza paymentStatus a PAID y emite evento WebSocket', async () => {
      mockPaymentGet.mockResolvedValueOnce({
        id: 777888,
        status: 'approved',
        external_reference: 'order-1',
      });
      mockOrderModel.findById.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue({
          _id: 'order-1',
          userId: 'user-1',
          status: OrderStatus.PENDING,
          paymentStatus: PaymentStatus.PENDING,
        }),
      });
      const updatedDoc = {
        _id: 'order-1',
        userId: 'user-1',
        status: OrderStatus.PAID,
        paymentStatus: PaymentStatus.PAID,
        paymentId: '777888',
      };
      mockOrderModel.findByIdAndUpdate.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue(updatedDoc),
      });

      const res = await service.verifyPayment('777888', 'order-1');

      expect(res.status).toBe(OrderStatus.PAID);
      expect(res.paymentStatus).toBe(PaymentStatus.PAID);
      expect(mockEventsGateway.emitOrderStatusUpdate).toHaveBeenCalledWith(
        'user-1',
        updatedDoc,
      );
    });

    it('rechaza con BadRequestException si external_reference no coincide con expectedOrderId (anti-fraude)', async () => {
      mockPaymentGet.mockResolvedValueOnce({
        id: 777888,
        status: 'approved',
        external_reference: 'otra-orden',
      });

      await expect(service.verifyPayment('777888', 'mi-orden')).rejects.toThrow(
        BadRequestException,
      );
      expect(mockOrderModel.findByIdAndUpdate).not.toHaveBeenCalled();
    });

    it('mantiene idempotencia y no retrocede una orden que ya fue confirmada o entregada', async () => {
      mockPaymentGet.mockResolvedValueOnce({
        id: 777888,
        status: 'approved',
        external_reference: 'order-1',
      });
      mockOrderModel.findById.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue({
          _id: 'order-1',
          userId: 'user-1',
          status: OrderStatus.PREPARING,
          paymentStatus: PaymentStatus.PAID,
        }),
      });

      const res = await service.verifyPayment('777888');

      expect(res.status).toBe(OrderStatus.PREPARING);
      expect(mockOrderModel.findByIdAndUpdate).not.toHaveBeenCalled();
    });

    it('maneja estados rejected y pending de MercadoPago y rechaza si falta external_reference o la orden no existe', async () => {
      mockPaymentGet.mockResolvedValueOnce({
        id: 101,
        status: 'rejected',
        external_reference: 'order-rej',
      });
      mockOrderModel.findById.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue({
          _id: 'order-rej',
          userId: 'user-1',
          status: OrderStatus.PENDING,
        }),
      });
      mockOrderModel.findByIdAndUpdate.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue({
          _id: 'order-rej',
          userId: 'user-1',
          status: OrderStatus.FAILED,
          paymentStatus: PaymentStatus.FAILED,
        }),
      });

      const rejRes = await service.verifyPayment('101');
      expect(rejRes.status).toBe(OrderStatus.FAILED);

      mockPaymentGet.mockResolvedValueOnce({
        id: 102,
        status: 'in_process',
        external_reference: 'order-pend',
      });
      mockOrderModel.findById.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue({
          _id: 'order-pend',
          userId: 'user-1',
          status: OrderStatus.PENDING,
        }),
      });
      mockOrderModel.findByIdAndUpdate.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue({
          _id: 'order-pend',
          userId: 'user-1',
          status: OrderStatus.PENDING,
          paymentStatus: PaymentStatus.PENDING,
        }),
      });
      const pendRes = await service.verifyPayment('102');
      expect(pendRes.status).toBe(OrderStatus.PENDING);

      mockPaymentGet.mockResolvedValueOnce({ id: 103, status: 'approved' });
      await expect(service.verifyPayment('103')).rejects.toThrow(
        BadRequestException,
      );

      mockPaymentGet.mockResolvedValueOnce({
        id: 104,
        status: 'approved',
        external_reference: 'missing-order',
      });
      mockOrderModel.findById.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue(null),
      });
      await expect(service.verifyPayment('104')).rejects.toThrow(
        BadRequestException,
      );
    });

    it('no sobrescribe una orden CANCELLED con un rechazo tardío ni duplica actualización si ya está PAID', async () => {
      mockPaymentGet.mockResolvedValueOnce({
        id: 201,
        status: 'rejected',
        external_reference: 'order-cancel',
      });
      mockOrderModel.findById.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue({
          _id: 'order-cancel',
          userId: 'user-1',
          status: OrderStatus.CANCELLED,
          paymentStatus: PaymentStatus.PENDING,
        }),
      });

      const cancelRes = await service.verifyPayment('201');
      expect(cancelRes.status).toBe(OrderStatus.CANCELLED);
      expect(mockOrderModel.findByIdAndUpdate).not.toHaveBeenCalled();

      mockPaymentGet.mockResolvedValueOnce({
        id: 202,
        status: 'approved',
        external_reference: 'order-paid',
      });
      mockOrderModel.findById.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue({
          _id: 'order-paid',
          userId: 'user-1',
          status: OrderStatus.PAID,
          paymentStatus: PaymentStatus.PAID,
        }),
      });

      const paidRes = await service.verifyPayment('202');
      expect(paidRes.status).toBe(OrderStatus.PAID);
      expect(mockOrderModel.findByIdAndUpdate).not.toHaveBeenCalled();
    });

    it('envía la factura por correo una sola vez al aprobar pago con MercadoPago (guardia atómica invoiceSentAt)', async () => {
      const invoiceService = await buildModule(
        {
          MERCADOPAGO_ACCESS_TOKEN: 'APP_USR-live',
          APP_URL: 'https://api.deliveryproo.com',
        },
        true,
      );

      mockPaymentGet.mockResolvedValueOnce({
        id: 888999,
        status: 'approved',
        external_reference: 'order-inv-1',
      });
      mockOrderModel.findById.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue({
          _id: 'order-inv-1',
          userId: 'user-1',
          status: OrderStatus.PENDING,
          paymentStatus: PaymentStatus.PENDING,
          invoiceSentAt: null,
        }),
      });
      const updatedDoc = {
        _id: 'order-inv-1',
        userId: 'user-1',
        items: [{ name: 'Aguardiente', quantity: 1, price: 45000 }],
        subtotal: 45000,
        deliveryFee: 5000,
        total: 50000,
        address: 'Calle 10',
        status: OrderStatus.PAID,
        paymentMethod: 'MERCADOPAGO',
        paymentStatus: PaymentStatus.PAID,
        paymentId: '888999',
        paidAt: new Date(),
      };
      mockOrderModel.findByIdAndUpdate.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue(updatedDoc),
      });
      mockOrderModel.findOneAndUpdate.mockReturnValueOnce({
        exec: jest
          .fn()
          .mockResolvedValue({ ...updatedDoc, invoiceSentAt: new Date() }),
      });

      await invoiceService.verifyPayment('888999', 'order-inv-1');
      // Permitir que la promesa fire-and-forget de sendPaidInvoiceOnce se resuelva
      await new Promise((resolve) => setImmediate(resolve));

      expect(mockOrderModel.findOneAndUpdate).toHaveBeenCalledWith(
        { _id: 'order-inv-1', invoiceSentAt: null },
        expect.objectContaining({
          $set: expect.objectContaining({ invoiceSentAt: expect.any(Date) }),
        }),
        { new: true },
      );
      expect(mockMailService.sendOrderInvoiceEmail).toHaveBeenCalledTimes(1);
      expect(mockMailService.sendOrderInvoiceEmail).toHaveBeenCalledWith(
        expect.objectContaining({
          to: 'cliente@deliveryproo.com',
          orderId: 'order-inv-1',
          total: 50000,
          paymentId: '888999',
        }),
      );

      // Si otro proceso ya reclamó invoiceSentAt (findOneAndUpdate retorna null), no reenvía
      mockMailService.sendOrderInvoiceEmail.mockClear();
      mockPaymentGet.mockResolvedValueOnce({
        id: 888999,
        status: 'approved',
        external_reference: 'order-inv-2',
      });
      mockOrderModel.findById.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue({
          _id: 'order-inv-2',
          userId: 'user-1',
          status: OrderStatus.PENDING,
          paymentStatus: PaymentStatus.PENDING,
          invoiceSentAt: null,
        }),
      });
      mockOrderModel.findByIdAndUpdate.mockReturnValueOnce({
        exec: jest
          .fn()
          .mockResolvedValue({ ...updatedDoc, _id: 'order-inv-2' }),
      });
      mockOrderModel.findOneAndUpdate.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue(null),
      });

      await invoiceService.verifyPayment('888999', 'order-inv-2');
      await new Promise((resolve) => setImmediate(resolve));

      expect(mockMailService.sendOrderInvoiceEmail).not.toHaveBeenCalled();
    });
  });
});
