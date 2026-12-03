import { Test, TestingModule } from '@nestjs/testing';
import { EventsGateway, RIDERS_AVAILABLE_ROOM } from './events.gateway';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import {
  isOriginAllowed,
  parseAllowedOrigins,
} from '../../common/utils/cors.util';

describe('EventsGateway', () => {
  let gateway: EventsGateway;
  const mockJwtService = {
    verify: jest.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        EventsGateway,
        {
          provide: JwtService,
          useValue: mockJwtService,
        },
        {
          provide: ConfigService,
          useValue: { get: jest.fn().mockReturnValue('secret') },
        },
      ],
    }).compile();

    gateway = module.get<EventsGateway>(EventsGateway);
    jest.clearAllMocks();
  });

  it('should be defined', () => {
    expect(gateway).toBeDefined();
  });

  it('une a usuarios con rol DELIVERY a la sala riders_available al conectarse y no expone el JWT en logs', async () => {
    const logSpy = jest.spyOn((gateway as any).logger, 'log');
    mockJwtService.verify.mockReturnValue({
      sub: 'rider-123',
      role: 'DELIVERY',
    });

    const mockClient = {
      id: 'sock-1',
      handshake: {
        auth: { token: 'Bearer super-secret-jwt-value' },
        headers: { authorization: 'Bearer super-secret-jwt-value' },
        query: {},
      },
      join: jest.fn(),
      disconnect: jest.fn(),
    } as any;

    await gateway.handleConnection(mockClient);

    expect(mockClient.join).toHaveBeenCalledWith('rider-123');
    expect(mockClient.join).toHaveBeenCalledWith(RIDERS_AVAILABLE_ROOM);
    expect(mockClient.disconnect).not.toHaveBeenCalled();

    const allLoggedMessages = logSpy.mock.calls
      .map((c) => String(c[0]))
      .join(' ');
    expect(allLoggedMessages).not.toContain('super-secret-jwt-value');
  });

  it('emite new_available_order y order_taken hacia la sala riders_available', () => {
    const emitMock = jest.fn();
    const toMock = jest.fn().mockReturnValue({ emit: emitMock });
    gateway.server = { to: toMock } as any;

    gateway.emitNewAvailableOrder({ _id: 'ord-1', status: 'PREPARING' });
    expect(toMock).toHaveBeenCalledWith(RIDERS_AVAILABLE_ROOM);
    expect(emitMock).toHaveBeenCalledWith('new_available_order', {
      _id: 'ord-1',
      status: 'PREPARING',
    });

    gateway.emitOrderTaken('ord-1', 'rider-123');
    expect(emitMock).toHaveBeenCalledWith('order_taken', {
      orderId: 'ord-1',
      takenBy: 'rider-123',
    });
  });

  describe('CORS estricto compartido (REST & WebSockets)', () => {
    it('rechaza orígenes no autorizados en producción y bloquea wildcard * en producción', () => {
      const allowed = parseAllowedOrigins(
        'https://app.deliverypro.co, https://admin.deliverypro.co/',
      );

      expect(
        isOriginAllowed('https://app.deliverypro.co', allowed, 'production'),
      ).toBe(true);
      expect(
        isOriginAllowed('https://admin.deliverypro.co', allowed, 'production'),
      ).toBe(true);
      expect(isOriginAllowed('https://evil.com', allowed, 'production')).toBe(
        false,
      );
      expect(isOriginAllowed('https://any.com', ['*'], 'production')).toBe(
        false,
      );
      expect(isOriginAllowed('https://any.com', [], 'production')).toBe(false);
      // Clientes móviles nativos / Postman sin header Origin
      expect(isOriginAllowed(undefined, allowed, 'production')).toBe(true);
    });
  });
});
