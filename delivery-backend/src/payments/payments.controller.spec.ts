import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';
import {
  buildMobilePaymentTargetUrl,
  isAllowedMobileReturnUrl,
  isCustomMobileScheme,
} from './payment-return.util';

describe('PaymentsController', () => {
  let controller: PaymentsController;

  const mockPaymentsService = {
    verifyPayment: jest.fn(),
    getPaymentMethodsConfig: jest.fn().mockReturnValue({
      mercadopago: { enabled: true, mode: 'production' },
      cashOnDelivery: { enabled: true },
    }),
    verifyWebhookSignature: jest.fn().mockReturnValue(true),
  };

  const buildController = async (env: Record<string, string | undefined>) => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [PaymentsController],
      providers: [
        { provide: PaymentsService, useValue: mockPaymentsService },
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn((key: string) => env[key]),
          },
        },
      ],
    }).compile();

    return module.get<PaymentsController>(PaymentsController);
  };

  const createMockRes = () => {
    const headers: Record<string, string> = {};
    const res: any = {
      status: jest.fn().mockReturnThis(),
      setHeader: jest.fn((k: string, v: string) => {
        headers[k] = v;
        return res;
      }),
      send: jest.fn().mockReturnThis(),
      redirect: jest.fn().mockReturnThis(),
      headers,
    };
    return res;
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    controller = await buildController({
      FRONTEND_URL: 'https://app.deliverypro.co',
      ALLOWED_ORIGINS: 'https://app.deliverypro.co',
      MOBILE_PAYMENT_RETURN_URL: 'deliverypro://payments',
    });
  });

  it('redirige 302 a FRONTEND_URL en retornos web estándar', async () => {
    const res = createMockRes();
    await controller.paymentSuccess(
      { external_reference: 'order-1', status: 'approved' },
      res,
    );

    expect(res.redirect).toHaveBeenCalledWith(
      302,
      'https://app.deliverypro.co/payments/success?external_reference=order-1&status=approved',
    );
  });

  it('redirige 302 al deep link deliverypro:// cuando platform=mobile', async () => {
    const res = createMockRes();
    await controller.paymentSuccess(
      {
        platform: 'mobile',
        external_reference: 'order-2',
        payment_id: '999888',
        status: 'approved',
      },
      res,
    );

    expect(mockPaymentsService.verifyPayment).toHaveBeenCalledWith(
      '999888',
      'order-2',
    );
    expect(res.redirect).toHaveBeenCalledWith(
      302,
      'deliverypro://payments/success?external_reference=order-2&payment_id=999888&status=approved',
    );
  });

  it('permite returnUrl autorizada con esquema exp:// para Expo Go y bloquea URLs externas no autorizadas', async () => {
    const resExpo = createMockRes();
    await controller.paymentPending(
      {
        platform: 'mobile',
        returnUrl: 'exp://192.168.1.7:8082/--/payments',
        external_reference: 'order-3',
      },
      resExpo,
    );
    expect(resExpo.redirect).toHaveBeenCalledWith(
      302,
      'exp://192.168.1.7:8082/--/payments/pending?external_reference=order-3',
    );

    const resEvil = createMockRes();
    await controller.paymentFailure(
      {
        platform: 'mobile',
        returnUrl: 'https://attacker.evil.com/steal',
        external_reference: 'order-4',
      },
      resEvil,
    );
    expect(resEvil.redirect).toHaveBeenCalledWith(
      302,
      'deliverypro://payments/failure?external_reference=order-4',
    );
  });

  it('retorna puente HTML con CSP nonce cuando platform=mobile&bridge=html', async () => {
    const res = createMockRes();
    await controller.paymentSuccess(
      {
        platform: 'mobile',
        bridge: 'html',
        external_reference: 'order-5',
      },
      res,
    );

    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.headers['Content-Security-Policy']).toContain('nonce-');
    expect(res.send).toHaveBeenCalledWith(
      expect.stringContaining(
        'deliverypro://payments/success?external_reference=order-5',
      ),
    );
  });

  it('retorna métodos de pago habilitados en GET /payments/methods e ignora webhook con firma inválida', async () => {
    expect(controller.getPaymentMethods()).toEqual({
      mercadopago: { enabled: true, mode: 'production' },
      cashOnDelivery: { enabled: true },
    });

    mockPaymentsService.verifyWebhookSignature.mockReturnValueOnce(false);
    const webhookRes = await controller.webhook(
      { type: 'payment', data: { id: '555' } },
      {},
      { 'x-signature': 'ts=1,v1=bad', 'x-request-id': 'req-1' },
    );

    expect(webhookRes).toEqual({ received: true, verified: false });
    expect(mockPaymentsService.verifyPayment).not.toHaveBeenCalled();
  });

  it('valida whitelist estricta y edge cases de payment-return.util', () => {
    expect(isAllowedMobileReturnUrl('javascript:alert(1)')).toBe(false);
    expect(isAllowedMobileReturnUrl('data:text/html,hi')).toBe(false);
    expect(isAllowedMobileReturnUrl('//evil.com')).toBe(false);
    expect(isAllowedMobileReturnUrl('not a url')).toBe(false);
    expect(
      isAllowedMobileReturnUrl('https://app.deliverypro.co/payments', [
        'https://app.deliverypro.co',
      ]),
    ).toBe(true);
    expect(isCustomMobileScheme(undefined)).toBe(false);
    expect(
      buildMobilePaymentTargetUrl(
        'deliverypro://payments/success',
        'success',
        new URLSearchParams(),
      ),
    ).toBe('deliverypro://payments/success');
  });
});
