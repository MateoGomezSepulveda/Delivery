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
});
