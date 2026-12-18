import { Logger } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';
import { MailService } from './mail.service';

jest.mock('nodemailer', () => ({
  createTransport: jest.fn(),
  createTestAccount: jest.fn(),
  getTestMessageUrl: jest.fn(),
}));

describe('MailService', () => {
  let service: MailService;
  let errorSpy: jest.SpyInstance;
  let warnSpy: jest.SpyInstance;

  const createServiceWithEnv = async (
    env: Record<string, string | undefined>,
  ) => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        MailService,
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn((key: string) => env[key]),
          },
        },
      ],
    }).compile();

    return module.get<MailService>(MailService);
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    errorSpy = jest.spyOn(Logger.prototype, 'error').mockImplementation();
    warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    service = await createServiceWithEnv({ NODE_ENV: 'test' });
  });

  afterEach(() => {
    errorSpy.mockRestore();
    warnSpy.mockRestore();
    jest.useRealTimers();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('usa fallback de consola en entorno test sin llamar red externa', async () => {
    const verifyRes = await service.sendEmailVerification(
      'cliente@correo.com',
      'Mateo <script>',
      '482913',
      'http://localhost:5173/verify-email?token=abc',
    );
    expect(verifyRes).toEqual({ sent: false, provider: 'console' });

    const resetRes = await service.sendPasswordResetEmail(
      'cliente@correo.com',
      'Mateo',
      'http://localhost:5173/reset-password?token=xyz',
    );
    expect(resetRes).toEqual({ sent: false, provider: 'console' });

    await expect(
      service.sendOrderStatusEmail(
        'cliente@correo.com',
        '64a000000000000000000010',
        'CONFIRMED',
      ),
    ).resolves.toBeUndefined();
  });

  it('configura timeouts cortos en transporter SMTP y envía correos reales (verificación, reset y estado)', async () => {
    const sendMailMock = jest.fn().mockResolvedValue({ messageId: 'msg-1' });
    (nodemailer.createTransport as jest.Mock).mockReturnValue({
      sendMail: sendMailMock,
    });
    (nodemailer.getTestMessageUrl as jest.Mock).mockReturnValue(false);

    const smtpService = await createServiceWithEnv({
      NODE_ENV: 'development',
      SMTP_HOST: 'smtp.gmail.com',
      SMTP_PORT: '587',
      SMTP_USER: 'demo@gmail.com',
      SMTP_PASS: 'abcd efgh ijkl mnop',
      MAIL_FROM: 'DeliveryPro <hola@deliverypro.co>',
    });

    const verifyRes = await smtpService.sendEmailVerification(
      'cliente@correo.com',
      'Mateo & Ana',
      '123456',
      'https://app.deliverypro.co/verify?token=t1',
    );
    expect(verifyRes).toEqual({
      sent: true,
      previewUrl: undefined,
      provider: 'smtp',
    });

    expect(nodemailer.createTransport).toHaveBeenCalledWith(
      expect.objectContaining({
        host: 'smtp.gmail.com',
        port: 587,
        secure: false,
        auth: { user: 'demo@gmail.com', pass: 'abcdefghijklmnop' },
        connectionTimeout: 4000,
        greetingTimeout: 4000,
        socketTimeout: 6000,
        dnsTimeout: 3000,
      }),
    );

    const resetRes = await smtpService.sendPasswordResetEmail(
      'cliente@correo.com',
      '',
      'https://app.deliverypro.co/reset?token=r1',
    );
    expect(resetRes).toEqual({
      sent: true,
      previewUrl: undefined,
      provider: 'smtp',
    });

    await smtpService.sendOrderStatusEmail(
      'cliente@correo.com',
      '64a000000000000000000010',
      'DELIVERED',
    );
    expect(sendMailMock).toHaveBeenCalledTimes(3);
  });

  it('inicializa Ethereal cuando no hay credenciales SMTP y retorna previewUrl', async () => {
    const sendMailMock = jest.fn().mockResolvedValue({ messageId: 'eth-1' });
    (nodemailer.createTestAccount as jest.Mock).mockResolvedValue({
      user: 'eth-user',
      pass: 'eth-pass',
    });
    (nodemailer.createTransport as jest.Mock).mockReturnValue({
      sendMail: sendMailMock,
    });
    (nodemailer.getTestMessageUrl as jest.Mock).mockReturnValue(
      'https://ethereal.email/message/eth-1',
    );

    const ethService = await createServiceWithEnv({ NODE_ENV: 'development' });

    const verifyRes = await ethService.sendEmailVerification(
      'user@mail.com',
      'Mateo',
      '999111',
      'http://localhost:5173/verify?token=abc',
    );
    expect(verifyRes).toEqual({
      sent: true,
      previewUrl: 'https://ethereal.email/message/eth-1',
      provider: 'ethereal',
    });

    const resetRes = await ethService.sendPasswordResetEmail(
      'user@mail.com',
      'Mateo',
      'http://localhost:5173/reset?token=xyz',
    );
    expect(resetRes.previewUrl).toBe('https://ethereal.email/message/eth-1');
  });

  it('hace fallback seguro a consola si Ethereal falla al inicializar o si sendMail arroja error', async () => {
    (nodemailer.createTestAccount as jest.Mock).mockRejectedValueOnce(
      new Error('Ethereal offline'),
    );
    const offlineService = await createServiceWithEnv({
      NODE_ENV: 'development',
    });
    const fallbackRes = await offlineService.sendEmailVerification(
      'user@mail.com',
      'Mateo',
      '111222',
      'http://localhost:5173/verify',
    );
    expect(fallbackRes).toEqual({ sent: false, provider: 'console' });

    const failingSendMail = jest
      .fn()
      .mockRejectedValue(new Error('SMTP connection refused'));
    (nodemailer.createTransport as jest.Mock).mockReturnValue({
      sendMail: failingSendMail,
    });
    const smtpFailService = await createServiceWithEnv({
      NODE_ENV: 'development',
      SMTP_HOST: 'smtp.ses.amazonaws.com',
      SMTP_PORT: '465',
      SMTP_SECURE: 'true',
      SMTP_USER: 'ses-user',
      SMTP_PASS: 'ses-pass',
    });

    const res1 = await smtpFailService.sendEmailVerification(
      'u@mail.com',
      'Mateo',
      '654321',
      'https://app.deliverypro.co/v',
    );
    expect(res1).toEqual({ sent: false, provider: 'console' });

    const res2 = await smtpFailService.sendPasswordResetEmail(
      'u@mail.com',
      'Mateo',
      'https://app.deliverypro.co/r',
    );
    expect(res2).toEqual({ sent: false, provider: 'console' });

    await expect(
      smtpFailService.sendOrderStatusEmail(
        'u@mail.com',
        '64a000000000000000000010',
        'PREPARING',
      ),
    ).resolves.toBeUndefined();
  });

  it('corta el envío por timeout global (sendMailWithTimeout) si el servidor SMTP no responde', async () => {
    jest.useFakeTimers();
    const neverEndingSendMail = jest.fn(() => new Promise(() => undefined));
    (nodemailer.createTransport as jest.Mock).mockReturnValue({
      sendMail: neverEndingSendMail,
    });

    const slowService = await createServiceWithEnv({
      NODE_ENV: 'development',
      SMTP_HOST: 'smtp.slow.test',
      SMTP_PORT: '587',
      SMTP_USER: 'u',
      SMTP_PASS: 'p',
    });

    const promise = slowService.sendEmailVerification(
      'u@mail.com',
      'Mateo',
      '000111',
      'https://app.deliverypro.co/v',
    );
    await jest.advanceTimersByTimeAsync(11000);
    const result = await promise;
    expect(result).toEqual({ sent: false, provider: 'console' });
  });

  it('genera factura HTML en fallback de consola durante pruebas (NODE_ENV=test)', async () => {
    const res = await service.sendOrderInvoiceEmail({
      to: 'comprador@correo.com',
      customerName: 'Ana María',
      orderId: '64a000000000000000000abc',
      items: [{ name: 'Ron Caldas 750ml', quantity: 2, price: 65000 }],
      subtotal: 130000,
      deliveryFee: 5000,
      total: 135000,
      address: 'Calle 10 #20-30, Medellín',
      paymentMethod: 'MERCADOPAGO',
      paymentStatus: 'PAID',
      paymentId: '123456789',
    });

    expect(res).toEqual({
      sent: false,
      provider: 'console',
      invoiceNumber: 'DP-000ABC',
    });
  });

  it('envía factura HTML por SMTP real escapando caracteres peligrosos e incluyendo descuentos y link del pedido', async () => {
    const sendMailMock = jest.fn().mockResolvedValue({ messageId: 'inv-1' });
    (nodemailer.createTransport as jest.Mock).mockReturnValue({
      sendMail: sendMailMock,
    });
    (nodemailer.getTestMessageUrl as jest.Mock).mockReturnValue(false);

    const smtpService = await createServiceWithEnv({
      NODE_ENV: 'production',
      SMTP_HOST: 'smtp.gmail.com',
      SMTP_PORT: '587',
      SMTP_USER: 'ventas@deliveryproo.com',
      SMTP_PASS: 'app-pass',
      FRONTEND_URL: 'https://deliveryproo.com',
      APP_URL: 'https://api.deliveryproo.com',
      JWT_SECRET: 'super-secret-jwt-key-for-invoice-pdf-signing-32chars',
    });

    const res = await smtpService.sendOrderInvoiceEmail({
      to: 'cliente@correo.com',
      customerName: 'Carlos <script>alert(1)</script>',
      customerPhone: '+573001112233',
      orderId: '64a000000000000000001234',
      items: [
        { name: 'Whisky <b>12 Años</b>', quantity: 1, price: 120000 },
        { name: 'Hielo 2kg', quantity: 2, price: 4000 },
      ],
      subtotal: 128000,
      riderDiscount: 12800,
      couponCode: 'PROMO10',
      couponDiscount: 10000,
      deliveryFee: 5000,
      total: 110200,
      address: 'Cra 43A #1-50',
      paymentMethod: 'CASH_ON_DELIVERY',
      paymentStatus: 'PENDING',
      cashAmountGiven: 150000,
      changeDue: 39800,
    });

    expect(res).toEqual({
      sent: true,
      previewUrl: undefined,
      provider: 'smtp',
      invoiceNumber: 'DP-001234',
    });

    expect(sendMailMock).toHaveBeenCalledTimes(1);
    const mailPayload = sendMailMock.mock.calls[0][0];
    expect(mailPayload.to).toBe('cliente@correo.com');
    expect(mailPayload.subject).toContain('DP-001234');
    expect(mailPayload.html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(mailPayload.html).toContain('&lt;b&gt;12 Años&lt;/b&gt;');
    expect(mailPayload.html).not.toContain('<script>');
    expect(mailPayload.html).toContain('PROMO10');
    expect(mailPayload.html).toContain('CONTRAENTREGA');
    expect(mailPayload.html).toContain(
      'https://deliveryproo.com/orders/64a000000000000000001234',
    );
    expect(mailPayload.html).toContain(
      '/api/v1/orders/64a000000000000000001234/invoice-pdf/public?',
    );
    expect(mailPayload.html).toContain('format=pos80');
    expect(mailPayload.attachments).toHaveLength(2);
    expect(mailPayload.attachments[0]).toEqual(
      expect.objectContaining({
        filename: 'Factura-DP-001234.pdf',
        contentType: 'application/pdf',
      }),
    );
    expect(mailPayload.attachments[1]).toEqual(
      expect.objectContaining({
        filename: 'Tirilla-POS-80mm-DP-001234.pdf',
        contentType: 'application/pdf',
      }),
    );
    expect(Buffer.isBuffer(mailPayload.attachments[0].content)).toBe(true);
    expect(
      (mailPayload.attachments[0].content as Buffer)
        .subarray(0, 5)
        .toString('utf8'),
    ).toBe('%PDF-');
    expect(
      (mailPayload.attachments[1].content as Buffer)
        .subarray(0, 5)
        .toString('utf8'),
    ).toBe('%PDF-');
    expect(mailPayload.text).toContain('DP-001234');
    expect(mailPayload.text).toContain('PROMO10');
  });

  it('genera buffers PDF válidos (Carta, Tirilla POS 80mm y 58mm) y firma/verifica enlaces temporales HMAC-SHA256', async () => {
    const signedService = await createServiceWithEnv({
      NODE_ENV: 'test',
      APP_URL: 'https://api.deliveryproo.com',
      JWT_SECRET: 'prod-secret-minimum-32-characters-long',
    });

    const samplePayload = {
      to: 'restaurante@correo.com',
      customerName: 'Restaurante La Brasa 🔥',
      customerPhone: '+573001112233',
      orderId: '64a00000000000000000abcd',
      items: [
        { name: 'Aguardiente Amarillo 750ml', quantity: 6, price: 48000 },
      ],
      subtotal: 288000,
      deliveryFee: 5000,
      total: 293000,
      address: 'Av. El Poblado #10-45',
      paymentMethod: 'MERCADOPAGO',
      paymentStatus: 'PAID',
      paymentId: '99887766',
    };

    const pdf = await signedService.generateInvoicePdfBuffer(samplePayload);
    expect(pdf.filename).toBe('Factura-DP-00ABCD.pdf');
    expect(pdf.invoiceNumber).toBe('DP-00ABCD');
    expect(pdf.format).toBe('letter');
    expect(pdf.buffer.subarray(0, 5).toString('utf8')).toBe('%PDF-');

    const pos80 = await signedService.generateInvoicePdfBuffer(
      samplePayload,
      'pos80',
    );
    expect(pos80.filename).toBe('Tirilla-POS-80mm-DP-00ABCD.pdf');
    expect(pos80.format).toBe('pos80');
    expect(pos80.buffer.subarray(0, 5).toString('utf8')).toBe('%PDF-');

    const pos58 = await signedService.generateInvoicePdfBuffer(
      samplePayload,
      'pos58',
    );
    expect(pos58.filename).toBe('Tirilla-POS-58mm-DP-00ABCD.pdf');
    expect(pos58.format).toBe('pos58');
    expect(pos58.buffer.subarray(0, 5).toString('utf8')).toBe('%PDF-');

    const url = signedService.buildSignedInvoicePdfUrl(
      '64a00000000000000000abcd',
      300,
      true,
      'pos80',
    );
    expect(url).toBeDefined();
    const parsed = new URL(url!);
    const exp = parsed.searchParams.get('exp')!;
    const sig = parsed.searchParams.get('sig')!;
    expect(parsed.searchParams.get('format')).toBe('pos80');

    expect(
      signedService.verifySignedInvoicePdf(
        '64a00000000000000000abcd',
        exp,
        sig,
      ),
    ).toBe(true);
    expect(
      signedService.verifySignedInvoicePdf(
        '64a000000000000000009999',
        exp,
        sig,
      ),
    ).toBe(false);
    expect(
      signedService.verifySignedInvoicePdf(
        '64a00000000000000000abcd',
        '1000',
        sig,
      ),
    ).toBe(false);
  });

  it('hace fallback seguro a consola si falla el envío SMTP de la factura', async () => {
    const failingSendMail = jest
      .fn()
      .mockRejectedValue(new Error('SMTP timeout'));
    (nodemailer.createTransport as jest.Mock).mockReturnValue({
      sendMail: failingSendMail,
    });

    const smtpService = await createServiceWithEnv({
      NODE_ENV: 'production',
      SMTP_HOST: 'smtp.gmail.com',
      SMTP_PORT: '587',
      SMTP_USER: 'ventas@deliveryproo.com',
      SMTP_PASS: 'app-pass',
    });

    const res = await smtpService.sendOrderInvoiceEmail({
      to: 'cliente@correo.com',
      orderId: '64a00000000000000000ffff',
      items: [{ name: 'Cerveza', quantity: 6, price: 5000 }],
      subtotal: 30000,
      deliveryFee: 5000,
      total: 35000,
      address: 'Calle 50',
      paymentMethod: 'MERCADOPAGO',
      paymentStatus: 'PAID',
    });

    expect(res).toEqual({
      sent: false,
      provider: 'console',
      invoiceNumber: 'DP-00FFFF',
    });
  });
});
