import { Logger } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { SmsService } from './sms.service';

describe('SmsService', () => {
  const originalFetch = global.fetch;
  let errorSpy: jest.SpyInstance;
  let warnSpy: jest.SpyInstance;

  const createServiceWithEnv = async (
    env: Record<string, string | undefined>,
  ) => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SmsService,
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn((key: string) => env[key]),
          },
        },
      ],
    }).compile();

    return module.get<SmsService>(SmsService);
  };

  beforeEach(() => {
    errorSpy = jest.spyOn(Logger.prototype, 'error').mockImplementation();
    warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
  });

  afterEach(() => {
    global.fetch = originalFetch;
    errorSpy.mockRestore();
    warnSpy.mockRestore();
    jest.restoreAllMocks();
  });

  it('usa fallback de consola en entorno test sin llamar a Twilio', async () => {
    const service = await createServiceWithEnv({ NODE_ENV: 'test' });

    expect(service.isConfigured()).toBe(false);
    expect(
      await service.sendVerificationSms('+573001234567', '482913'),
    ).toEqual({ sent: false, provider: 'console' });
    expect(await service.checkVerificationCode('+573001234567', '482913')).toBe(
      false,
    );
  });

  it('envía SMS real vía Twilio REST API cuando las credenciales están configuradas', async () => {
    const mockFetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ sid: 'SM123456' }),
    } as Response);
    global.fetch = mockFetch;

    const service = await createServiceWithEnv({
      NODE_ENV: 'development',
      TWILIO_ACCOUNT_SID: 'AC123',
      TWILIO_AUTH_TOKEN: 'secret-token',
      TWILIO_FROM_NUMBER: '+15005550006',
    });

    expect(service.isConfigured()).toBe(true);
    const result = await service.sendVerificationSms('+573001234567', '482913');

    expect(mockFetch).toHaveBeenCalledWith(
      'https://api.twilio.com/2010-04-01/Accounts/AC123/Messages.json',
      expect.objectContaining({
        method: 'POST',
        signal: expect.any(AbortSignal),
      }),
    );
    expect(result).toEqual({
      sent: true,
      provider: 'twilio',
      sid: 'SM123456',
    });
  });

  it('hace fallback seguro a consola si Twilio Programmable SMS responde error HTTP o timeout', async () => {
    const env = {
      NODE_ENV: 'development',
      TWILIO_ACCOUNT_SID: 'AC123',
      TWILIO_AUTH_TOKEN: 'secret-token',
      TWILIO_FROM_NUMBER: '+15005550006',
    };
    const service = await createServiceWithEnv(env);

    global.fetch = jest.fn().mockResolvedValueOnce({
      ok: false,
      status: 400,
      text: async () => 'Invalid To number',
    } as Response);
    expect(
      await service.sendVerificationSms('+573001234567', '482913'),
    ).toEqual({ sent: false, provider: 'console' });

    global.fetch = jest
      .fn()
      .mockRejectedValueOnce(
        new DOMException('The operation timed out', 'TimeoutError'),
      );
    expect(
      await service.sendVerificationSms('+573001234567', '482913'),
    ).toEqual({ sent: false, provider: 'console' });
  });

  it('usa Twilio Verify API y maneja éxito, error HTTP y fallo de red en envío y verificación', async () => {
    const service = await createServiceWithEnv({
      NODE_ENV: 'development',
      TWILIO_ACCOUNT_SID: 'AC123',
      TWILIO_AUTH_TOKEN: 'secret-token',
      TWILIO_VERIFY_SERVICE_SID: 'VA999888777',
    });

    expect(service.hasVerifyService()).toBe(true);
    expect(service.isConfigured()).toBe(true);

    const mockFetch = jest
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ sid: 'VE123456', status: 'pending' }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ status: 'approved', valid: true }),
      } as Response)
      .mockResolvedValueOnce({
        ok: false,
        status: 429,
        text: async () => 'Too many requests',
      } as Response)
      .mockRejectedValueOnce(new Error('Network down'))
      .mockResolvedValueOnce({
        ok: false,
        status: 404,
        text: async () => 'Not found',
      } as Response)
      .mockRejectedValueOnce(new Error('Verify check timeout'));
    global.fetch = mockFetch;

    expect(
      await service.sendVerificationSms('+573001234567', '482913'),
    ).toEqual({ sent: true, provider: 'twilio-verify', sid: 'VE123456' });
    expect(await service.checkVerificationCode('+573001234567', '654321')).toBe(
      true,
    );

    // Errores HTTP y de red en Twilio Verify -> fallback seguro
    expect(
      await service.sendVerificationSms('+573001234567', '482913'),
    ).toEqual({ sent: false, provider: 'console' });
    expect(
      await service.sendVerificationSms('+573001234567', '482913'),
    ).toEqual({ sent: false, provider: 'console' });
    expect(await service.checkVerificationCode('+573001234567', '000000')).toBe(
      false,
    );
    expect(await service.checkVerificationCode('+573001234567', '000000')).toBe(
      false,
    );
  });
});
