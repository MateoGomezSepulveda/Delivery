import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { WINSTON_MODULE_NEST_PROVIDER } from 'nest-winston';
import { Logger, ValidationPipe } from '@nestjs/common';
import helmet from 'helmet';
import { HttpExceptionFilter } from './common/filters/http-exception.filter';
import { TransformInterceptor } from './common/interceptors/transform.interceptor';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { json } from 'express';
import ExpressMongoSanitize from 'express-mongo-sanitize';
import { AuditLogInterceptor } from './common/interceptors/audit-log.interceptor';
import { createCorsOriginValidator } from './common/utils/cors.util';
import { RedisIoAdapter } from './events/redis-io.adapter';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const bootstrapLogger = new Logger('Bootstrap');

  // Habilita cierre limpio de MongoDB, Redis y BullMQ ante SIGTERM/SIGINT (Docker / AWS ECS)
  app.enableShutdownHooks();

  // Confía en el primer proxy inverso (AWS ALB / Nginx) para leer IP real y X-Forwarded-Proto
  const expressInstance = app.getHttpAdapter().getInstance();
  if (typeof expressInstance?.set === 'function') {
    expressInstance.set('trust proxy', 1);
  }

  app.use(json({ limit: '10mb' }));
  app.use((req, res, next) => {
    Object.defineProperty(req, 'query', {
      value: req.query,
      writable: true,
      enumerable: true,
      configurable: true,
    });
    next();
  });
  app.use(ExpressMongoSanitize());
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  app.setGlobalPrefix('api/v1', {
    exclude: ['.well-known/assetlinks.json'],
  });
  // Agrega el logger de Winston
  app.useLogger(app.get(WINSTON_MODULE_NEST_PROVIDER));

  app.useGlobalFilters(new HttpExceptionFilter());
  app.useGlobalInterceptors(
    new TransformInterceptor(),
    new AuditLogInterceptor(),
  );
  const isDevelopment = process.env.NODE_ENV !== 'production';

  if (!isDevelopment) {
    // Redirección forzada HTTP -> HTTPS detrás de ALB en producción (excepto health checks y assetlinks)
    app.use((req, res, next) => {
      const forwardedProto = req.headers['x-forwarded-proto'];
      const path = req.path || req.url || '';
      const isExemptPath =
        path.startsWith('/api/v1/health') ||
        path === '/.well-known/assetlinks.json';

      if (forwardedProto === 'http' && !isExemptPath) {
        const host = req.headers.host;
        if (host) {
          return res.redirect(
            301,
            `https://${host}${req.originalUrl || req.url}`,
          );
        }
      }
      next();
    });
  }

  if (isDevelopment) {
    app.use(
      helmet({
        contentSecurityPolicy: {
          directives: {
            defaultSrc: ["'self'"],
            styleSrc: ["'self'", "'unsafe-inline'"],
            scriptSrc: ["'self'", "'unsafe-inline'"],
            imgSrc: ["'self'", 'data:', 'https:'],
          },
        },
      }),
    );
  } else {
    app.use(helmet());
  }

  app.enableCors({
    origin: createCorsOriginValidator(),
    methods: ['GET', 'HEAD', 'PUT', 'PATCH', 'POST', 'DELETE'],
    credentials: true,
  });

  if (process.env.SOCKET_REDIS_ADAPTER_ENABLED === 'true') {
    const mongoUri = process.env.MONGO_URI || '';
    let redisUrl = process.env.REDIS_URL || 'redis://localhost:6379';
    if (mongoUri.includes('@mongo') && redisUrl.includes('localhost')) {
      redisUrl = redisUrl.replace('localhost', 'redis');
    }
    const redisIoAdapter = new RedisIoAdapter(app);
    try {
      await redisIoAdapter.connectToRedis(redisUrl);
      app.useWebSocketAdapter(redisIoAdapter);
    } catch (error) {
      bootstrapLogger.warn(
        `No se pudo activar RedisIoAdapter (${(error as Error).message}). Usando adaptador WebSocket en memoria.`,
      );
    }
  }

  if (isDevelopment) {
    const config = new DocumentBuilder()
      .setTitle('Delivery API')
      .setDescription('API de delivery')
      .setVersion('1.0')
      .addBearerAuth() // habilita el boton el cual autoriza el JWT
      .build();

    const document = SwaggerModule.createDocument(app, config);
    SwaggerModule.setup('api/docs', app, document);
  }

  await app.listen(process.env.PORT ?? 3000);
}
bootstrap();
