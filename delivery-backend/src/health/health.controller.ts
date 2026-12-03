import { Controller, Get, Inject, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CACHE_MANAGER, type Cache } from '@nestjs/cache-manager';
import {
  HealthCheck,
  HealthCheckError,
  HealthCheckService,
  HealthIndicatorResult,
  MemoryHealthIndicator,
  MongooseHealthIndicator,
} from '@nestjs/terminus';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from 'src/auth/public.decorator';

@ApiTags('Health')
@Controller('health')
export class HealthController {
  constructor(
    private readonly health: HealthCheckService,
    private readonly db: MongooseHealthIndicator,
    private readonly memory: MemoryHealthIndicator,
    @Optional() private readonly configService?: ConfigService,
    @Optional() @Inject(CACHE_MANAGER) private readonly cacheManager?: Cache,
  ) {}

  private getHeapLimitBytes(): number {
    const heapMb = Number(
      this.configService?.get<number>('HEALTH_MEMORY_HEAP_MB') || 300,
    );
    return Math.max(128, heapMb) * 1024 * 1024;
  }

  private async checkRedisCache(): Promise<HealthIndicatorResult> {
    const nodeEnv =
      this.configService?.get<string>('NODE_ENV') ?? process.env.NODE_ENV;
    if (nodeEnv === 'test' || !this.cacheManager) {
      return {
        redis_cache: { status: 'up' },
      };
    }

    const probeKey = 'health:redis:probe';
    const probeValue = String(Date.now());
    try {
      await this.cacheManager.set(probeKey, probeValue, 5000);
      const readBack = await this.cacheManager.get<string>(probeKey);
      if (readBack !== probeValue) {
        throw new Error('Redis cache probe mismatch');
      }
      return {
        redis_cache: { status: 'up' },
      };
    } catch (error) {
      throw new HealthCheckError('Redis cache health check failed', {
        redis_cache: {
          status: 'down',
          message: (error as Error).message,
        },
      });
    }
  }

  @Public()
  @Get()
  @HealthCheck()
  @ApiOperation({
    summary: 'Liveness check del servidor: MongoDB y uso de memoria heap',
  })
  check() {
    return this.health.check([
      // Revisa que Mongoose esté conectado y respondiendo
      () => this.db.pingCheck('mongodb'),
      // Revisa que la aplicación no supere el límite de memoria heap (default: 300MB)
      () => this.memory.checkHeap('memory_heap', this.getHeapLimitBytes()),
    ]);
  }

  @Public()
  @Get('ready')
  @HealthCheck()
  @ApiOperation({
    summary:
      'Readiness check completo: MongoDB, Redis Cache y uso de memoria heap',
  })
  ready() {
    return this.health.check([
      () => this.db.pingCheck('mongodb'),
      () => this.memory.checkHeap('memory_heap', this.getHeapLimitBytes()),
      () => this.checkRedisCache(),
    ]);
  }
}
