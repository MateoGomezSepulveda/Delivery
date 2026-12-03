import { Controller, Get, HttpStatus, Optional, Res } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { AppService } from './app.service';
import { Public } from './auth/public.decorator';

@ApiTags('App')
@Controller()
export class AppController {
  constructor(
    private readonly appService: AppService,
    @Optional() private readonly configService?: ConfigService,
  ) {}

  @Public()
  @Get()
  getHello(): string {
    return this.appService.getHello();
  }

  @Public()
  @Get('.well-known/assetlinks.json')
  @ApiOperation({
    summary:
      'Android Digital Asset Links para verificación de App Links en producción',
  })
  getAndroidAssetLinks(@Res() res: Response) {
    const packageName = (
      this.configService?.get<string>('ANDROID_APP_PACKAGE') ||
      process.env.ANDROID_APP_PACKAGE ||
      'com.deliverypro.app'
    ).trim();
    const rawFingerprints = (
      this.configService?.get<string>('ANDROID_SHA256_CERT_FINGERPRINTS') ||
      process.env.ANDROID_SHA256_CERT_FINGERPRINTS ||
      ''
    )
      .split(',')
      .map((fp) => fp.trim())
      .filter(Boolean);

    const payload =
      rawFingerprints.length > 0
        ? [
            {
              relation: ['delegate_permission/common.handle_all_urls'],
              target: {
                namespace: 'android_app',
                package_name: packageName,
                sha256_cert_fingerprints: rawFingerprints,
              },
            },
          ]
        : [];

    return res
      .status(HttpStatus.OK)
      .setHeader('Content-Type', 'application/json; charset=utf-8')
      .setHeader('Cache-Control', 'public, max-age=300')
      .send(JSON.stringify(payload));
  }
}
