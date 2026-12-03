import { Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  ServiceAccount,
  cert,
  getApps,
  initializeApp,
} from 'firebase-admin/app';
import { getMessaging } from 'firebase-admin/messaging';
import { User, UserDocument } from '../users/schema/users.schema';

export interface SendPushResult {
  sent: boolean;
  successCount: number;
  failureCount: number;
  invalidTokens: string[];
}

const INVALID_FCM_ERROR_CODES = new Set([
  'messaging/invalid-registration-token',
  'messaging/registration-token-not-registered',
]);

const ORDER_STATUS_LABELS: Record<string, string> = {
  PENDING: 'pendiente de confirmación',
  PAID: 'pagado',
  CONFIRMED: 'confirmado',
  PREPARING: 'en preparación',
  OUT_FOR_DELIVERY: 'en camino hacia tu dirección',
  DELIVERED: 'entregado',
  CANCELLED: 'cancelado',
  FAILED: 'con pago fallido',
};

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);
  private firebaseReady = false;

  constructor(
    @Optional() private readonly configService?: ConfigService,
    @Optional()
    @InjectModel(User.name)
    private readonly userModel?: Model<UserDocument>,
  ) {
    this.initializeFirebase();
  }

  private getConfigValue(key: string): string {
    const value = this.configService
      ? this.configService.get<string>(key)
      : process.env[key];
    return (value ?? '').trim();
  }

  private resolveServiceAccount(): ServiceAccount | null {
    const rawJson = this.getConfigValue('FIREBASE_SERVICE_ACCOUNT_JSON');
    if (rawJson) {
      try {
        const decoded = rawJson.startsWith('{')
          ? rawJson
          : Buffer.from(rawJson, 'base64').toString('utf8');
        const parsed = JSON.parse(decoded) as Record<string, unknown>;
        const projectId = String(
          parsed.project_id ?? parsed.projectId ?? '',
        ).trim();
        const clientEmail = String(
          parsed.client_email ?? parsed.clientEmail ?? '',
        ).trim();
        const privateKey = String(
          parsed.private_key ?? parsed.privateKey ?? '',
        ).replace(/\\n/g, '\n');

        if (projectId && clientEmail && privateKey) {
          return { projectId, clientEmail, privateKey };
        }
      } catch (error) {
        this.logger.error(
          'FIREBASE_SERVICE_ACCOUNT_JSON contiene un JSON inválido.',
          error,
        );
      }
    }

    const projectId = this.getConfigValue('FIREBASE_PROJECT_ID');
    const clientEmail = this.getConfigValue('FIREBASE_CLIENT_EMAIL');
    const rawPrivateKey = this.getConfigValue('FIREBASE_PRIVATE_KEY');

    if (projectId && clientEmail && rawPrivateKey) {
      return {
        projectId,
        clientEmail,
        privateKey: rawPrivateKey.replace(/\\n/g, '\n'),
      };
    }

    return null;
  }

  private initializeFirebase(): void {
    const nodeEnv =
      this.configService?.get<string>('NODE_ENV') ?? process.env.NODE_ENV;
    const serviceAccount = this.resolveServiceAccount();
    const hasAdc = Boolean(
      this.getConfigValue('GOOGLE_APPLICATION_CREDENTIALS'),
    );

    if (!serviceAccount && !hasAdc) {
      if (nodeEnv !== 'test') {
        this.logger.warn(
          'Firebase Admin sin credenciales configuradas (FIREBASE_SERVICE_ACCOUNT_JSON o FIREBASE_PROJECT_ID/CLIENT_EMAIL/PRIVATE_KEY). Las push operarán en modo log.',
        );
      }
      this.firebaseReady = false;
      return;
    }

    try {
      if (!getApps().length) {
        if (serviceAccount) {
          initializeApp({
            credential: cert(serviceAccount),
          });
        } else {
          initializeApp();
        }
      }
      this.firebaseReady = true;
      this.logger.log(
        'Firebase Admin SDK inicializado para notificaciones Push.',
      );
    } catch (error) {
      this.firebaseReady = false;
      this.logger.error(
        'Firebase Admin no pudo inicializarse con las credenciales suministradas.',
        error,
      );
    }
  }

  isConfigured(): boolean {
    return this.firebaseReady;
  }

  private async pruneInvalidTokens(invalidTokens: string[]): Promise<void> {
    if (!invalidTokens.length || !this.userModel) return;
    try {
      await this.userModel.updateMany(
        { fcmTokens: { $in: invalidTokens } },
        { $pull: { fcmTokens: { $in: invalidTokens } } },
      );
      this.logger.log(
        `Se depuraron ${invalidTokens.length} token(s) FCM inválidos/expirados.`,
      );
    } catch (error) {
      this.logger.warn(
        `No se pudieron depurar tokens FCM inválidos: ${(error as Error).message}`,
      );
    }
  }

  async sendOrderStatusPush(
    tokens: string[],
    orderId: string,
    status: string,
  ): Promise<SendPushResult> {
    const uniqueTokens = Array.from(
      new Set((tokens ?? []).map((t) => t?.trim()).filter(Boolean)),
    );

    if (uniqueTokens.length === 0) {
      return {
        sent: false,
        successCount: 0,
        failureCount: 0,
        invalidTokens: [],
      };
    }

    const shortOrderId = orderId.slice(-6).toUpperCase();
    const statusLabel = ORDER_STATUS_LABELS[status] ?? status;

    if (!this.firebaseReady) {
      this.logger.log(
        `[PUSH FALLBACK] Orden #${shortOrderId} -> ${status} (${uniqueTokens.length} dispositivo(s))`,
      );
      return {
        sent: false,
        successCount: 0,
        failureCount: 0,
        invalidTokens: [],
      };
    }

    try {
      const message = {
        notification: {
          title: 'Actualización de tu pedido',
          body: `Tu pedido #${shortOrderId} ahora está ${statusLabel}.`,
        },
        data: {
          type: 'order_status_updated',
          orderId: String(orderId),
          status: String(status),
          deepLink: `deliverypro://orders/${orderId}`,
        },
        android: {
          priority: 'high' as const,
          notification: {
            channelId: 'orders_updates',
            sound: 'default',
          },
        },
        tokens: uniqueTokens,
      };

      const response = await getMessaging().sendEachForMulticast(message);
      const invalidTokens: string[] = [];

      response.responses?.forEach((res, idx) => {
        if (!res.success) {
          const errorCode = res.error?.code;
          if (errorCode && INVALID_FCM_ERROR_CODES.has(errorCode)) {
            invalidTokens.push(uniqueTokens[idx]);
          }
        }
      });

      if (invalidTokens.length > 0) {
        await this.pruneInvalidTokens(invalidTokens);
      }

      this.logger.log(
        `Notificación Push enviada: ${response.successCount} exitosas, ${response.failureCount} fallidas`,
      );

      return {
        sent: response.successCount > 0,
        successCount: response.successCount,
        failureCount: response.failureCount,
        invalidTokens,
      };
    } catch (error) {
      this.logger.error('Error enviando notificación Push', error);
      return {
        sent: false,
        successCount: 0,
        failureCount: uniqueTokens.length,
        invalidTokens: [],
      };
    }
  }
}
