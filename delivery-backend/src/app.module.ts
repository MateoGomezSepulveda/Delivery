import { MongooseModule } from '@nestjs/mongoose';
import { Module, NestModule, MiddlewareConsumer } from '@nestjs/common';
import { CacheModule } from '@nestjs/cache-manager';
import KeyvRedis from '@keyv/redis';
import { UsersModule } from './users/users.module';
import { AuthModule } from './auth/auth.module';
import { ProductsModule } from './products/products.module';
import { CategoriesModule } from './categories/categories.module';
import { CartModule } from './cart/cart.module';
import { OrdersModule } from './orders/orders.module';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { ThrottlerModule, ThrottlerGuard } from '@nestjs/throttler';
import { APP_GUARD } from '@nestjs/core';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { JwtAuthGuard } from './auth/jwt-auth.guard';
import { RolesGuard } from './auth/roles.guard';
import { RequestLoggerMiddleware } from './common/middleware/request-logger.middleware';
import { WinstonModule } from 'nest-winston';
import { winstonConfig } from './common/logger/winston.config';
import { HealthModule } from './health/health.module';
import { AddressesModule } from './addresses/addresses.module';
import { UploadsModule } from './uploads/uploads.module';
import { PaymentsModule } from './payments/payments.module';
import { MailModule } from './mail/mail.module';
import { NotificationsModule } from './notifications/notifications.module';
import { DeliveryModule } from './delivery/delivery.module';
import { EventsModule } from './events/events.module';
import { ReviewsModule } from './reviews/reviews.module';
import { CouponsModule } from './coupons/coupons.module';
import { QueuesModule } from './queues/queues.module';
import { AnalyticsModule } from './analytics/analytics.module';
import { SmsModule } from './sms/sms.module';
import * as Joi from 'joi';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: [`.env.${process.env.NODE_ENV || 'development'}`, '.env'],
      validationSchema: Joi.object({
        PORT: Joi.number().default(3000),
        NODE_ENV: Joi.string()
          .valid('development', 'staging', 'production', 'test')
          .default('development'),
        MONGO_URI: Joi.string().required(),
        JWT_SECRET: Joi.when('NODE_ENV', {
          is: 'production',
          then: Joi.string().min(32).required(),
          otherwise: Joi.string().required(),
        }),
        JWT_REFRESH_SECRET: Joi.when('NODE_ENV', {
          is: 'production',
          then: Joi.string().min(32).required(),
          otherwise: Joi.string().optional().allow(''),
        }),
        JWT_ACCESS_EXPIRATION: Joi.string().default('1h'),
        ALLOWED_ORIGINS: Joi.when('NODE_ENV', {
          is: 'production',
          then: Joi.string().min(1).required(),
          otherwise: Joi.string().optional().allow(''),
        }),
        FRONTEND_URL: Joi.when('NODE_ENV', {
          is: 'production',
          then: Joi.string()
            .uri({ scheme: ['https'] })
            .required(),
          otherwise: Joi.string().optional().allow(''),
        }),
        APP_URL: Joi.when('NODE_ENV', {
          is: 'production',
          then: Joi.string()
            .uri({ scheme: ['https'] })
            .required(),
          otherwise: Joi.string().optional().allow(''),
        }),
        REDIS_URL: Joi.string().default('redis://localhost:6379'),
        DELIVERY_FEE: Joi.number().min(0).default(5000),
        RIDER_APPLICATIONS_ENABLED: Joi.boolean().default(false),
        MERCADOPAGO_WEBHOOK_SECRET: Joi.string().optional().allow(''),
        HEALTH_MEMORY_HEAP_MB: Joi.number().min(128).default(300),
        MOBILE_PAYMENT_RETURN_URL: Joi.string().default(
          'deliverypro://payments',
        ),
        ANDROID_APP_PACKAGE: Joi.string().default('com.deliverypro.app'),
        ANDROID_SHA256_CERT_FINGERPRINTS: Joi.string().optional().allow(''),
        SOCKET_REDIS_ADAPTER_ENABLED: Joi.boolean().default(false),
        FIREBASE_SERVICE_ACCOUNT_JSON: Joi.string().optional().allow(''),
        FIREBASE_PROJECT_ID: Joi.string().optional().allow(''),
        FIREBASE_CLIENT_EMAIL: Joi.string().optional().allow(''),
        FIREBASE_PRIVATE_KEY: Joi.string().optional().allow(''),
      }),
    }),
    CacheModule.registerAsync({
      isGlobal: true,
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => {
        const isTest = configService.get<string>('NODE_ENV') === 'test';
        const mongoUri = configService.get<string>('MONGO_URI') || '';
        let redisUrl =
          configService.get<string>('REDIS_URL') || 'redis://localhost:6379';
        if (mongoUri.includes('@mongo') && redisUrl.includes('localhost')) {
          redisUrl = redisUrl.replace('localhost', 'redis');
        }
        return {
          stores: isTest ? undefined : [new KeyvRedis(redisUrl)],
          ttl: 600 * 1000, // 10 minutos por defecto
        };
      },
    }),
    ThrottlerModule.forRoot([
      {
        ttl: 60000,
        limit: 100,
      },
    ]),

    MongooseModule.forRootAsync({
      inject: [ConfigService],
      useFactory: async (configService: ConfigService) => ({
        uri: configService.get<string>('MONGO_URI'),
      }),
    }),
    WinstonModule.forRoot(winstonConfig),
    QueuesModule,
    UsersModule,
    AuthModule,
    ProductsModule,
    CategoriesModule,
    CartModule,
    OrdersModule,
    HealthModule,
    AddressesModule,
    UploadsModule,
    PaymentsModule,
    MailModule,
    SmsModule,
    NotificationsModule,
    DeliveryModule,
    EventsModule,
    ReviewsModule,
    CouponsModule,
    AnalyticsModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
    {
      provide: APP_GUARD,
      useClass: JwtAuthGuard,
    },
    {
      provide: APP_GUARD,
      useClass: RolesGuard,
    },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(RequestLoggerMiddleware).forRoutes('*');
  }
}
