import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { getModelToken } from '@nestjs/mongoose';
import { NotificationsService } from './notifications.service';
import { User } from '../users/schema/users.schema';

const mockInitializeApp = jest.fn();
const mockCert = jest.fn((sa) => ({ mockedCert: sa }));
const mockGetApps = jest.fn();
const mockSendEachForMulticast = jest.fn();

jest.mock('firebase-admin/app', () => ({
  initializeApp: (...args: unknown[]) => mockInitializeApp(...args),
  cert: (sa: unknown) => mockCert(sa),
  getApps: () => mockGetApps(),
}));

jest.mock('firebase-admin/messaging', () => ({
  getMessaging: () => ({
    sendEachForMulticast: (...args: unknown[]) =>
      mockSendEachForMulticast(...args),
  }),
}));

describe('NotificationsService', () => {
  const mockUserModel = {
    updateMany: jest.fn().mockResolvedValue({ modifiedCount: 1 }),
  };

  const createService = async (env: Record<string, string | undefined>) => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        NotificationsService,
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn((key: string) => env[key]),
          },
        },
        {
          provide: getModelToken(User.name),
          useValue: mockUserModel,
        },
      ],
    }).compile();

    return module.get<NotificationsService>(NotificationsService);
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockGetApps.mockReturnValue([]);
  });

  it('opera en modo fallback seguro cuando no hay credenciales de Firebase configuradas', async () => {
    const service = await createService({ NODE_ENV: 'test' });

    expect(service).toBeDefined();
    expect(service.isConfigured()).toBe(false);
    expect(mockInitializeApp).not.toHaveBeenCalled();

    const result = await service.sendOrderStatusPush(
      ['token-1'],
      '64a000000000000000000010',
      'OUT_FOR_DELIVERY',
    );
    expect(result).toEqual({
      sent: false,
      successCount: 0,
      failureCount: 0,
      invalidTokens: [],
    });
    expect(mockSendEachForMulticast).not.toHaveBeenCalled();
  });

  it('inicializa Firebase Admin con FIREBASE_SERVICE_ACCOUNT_JSON y envía push con deepLink', async () => {
    const serviceAccountJson = JSON.stringify({
      project_id: 'deliverypro-prod',
      client_email: 'firebase@deliverypro.iam.gserviceaccount.com',
      private_key:
        '-----BEGIN PRIVATE KEY-----\\nMOCK\\n-----END PRIVATE KEY-----',
    });

    const service = await createService({
      NODE_ENV: 'production',
      FIREBASE_SERVICE_ACCOUNT_JSON: serviceAccountJson,
    });

    expect(service.isConfigured()).toBe(true);
    expect(mockCert).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: 'deliverypro-prod',
        clientEmail: 'firebase@deliverypro.iam.gserviceaccount.com',
        privateKey:
          '-----BEGIN PRIVATE KEY-----\nMOCK\n-----END PRIVATE KEY-----',
      }),
    );
    expect(mockInitializeApp).toHaveBeenCalled();

    mockSendEachForMulticast.mockResolvedValueOnce({
      successCount: 1,
      failureCount: 1,
      responses: [
        { success: true, messageId: 'msg-1' },
        {
          success: false,
          error: { code: 'messaging/registration-token-not-registered' },
        },
      ],
    });

    const result = await service.sendOrderStatusPush(
      ['valid-token', 'expired-token', 'valid-token'],
      '64a000000000000000000010',
      'OUT_FOR_DELIVERY',
    );

    expect(mockSendEachForMulticast).toHaveBeenCalledWith(
      expect.objectContaining({
        tokens: ['valid-token', 'expired-token'],
        data: expect.objectContaining({
          type: 'order_status_updated',
          orderId: '64a000000000000000000010',
          status: 'OUT_FOR_DELIVERY',
          deepLink: 'deliverypro://orders/64a000000000000000000010',
        }),
      }),
    );
    expect(mockUserModel.updateMany).toHaveBeenCalledWith(
      { fcmTokens: { $in: ['expired-token'] } },
      { $pull: { fcmTokens: { $in: ['expired-token'] } } },
    );
    expect(result).toEqual({
      sent: true,
      successCount: 1,
      failureCount: 1,
      invalidTokens: ['expired-token'],
    });
  });

  it('inicializa Firebase Admin usando variables individuales (PROJECT_ID, CLIENT_EMAIL, PRIVATE_KEY)', async () => {
    const service = await createService({
      NODE_ENV: 'production',
      FIREBASE_PROJECT_ID: 'deliverypro-env',
      FIREBASE_CLIENT_EMAIL: 'svc@deliverypro.iam.gserviceaccount.com',
      FIREBASE_PRIVATE_KEY: 'line1\\nline2',
    });

    expect(service.isConfigured()).toBe(true);
    expect(mockCert).toHaveBeenCalledWith({
      projectId: 'deliverypro-env',
      clientEmail: 'svc@deliverypro.iam.gserviceaccount.com',
      privateKey: 'line1\nline2',
    });
  });
});
