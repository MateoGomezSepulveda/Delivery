import {
  Controller,
  Post,
  Get,
  Body,
  Headers,
  Query,
  Res,
  Logger,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import * as crypto from 'crypto';
import { ConfigService } from '@nestjs/config';
import { PaymentsService } from './payments.service';
import { ApiTags, ApiOperation } from '@nestjs/swagger';
import { Public } from '../auth/public.decorator';
import {
  PaymentReturnOutcome,
  buildMobilePaymentTargetUrl,
  buildPaymentMobileBridgeHtml,
  isAllowedMobileReturnUrl,
  isCustomMobileScheme,
} from './payment-return.util';

@ApiTags('Payments')
@Controller('payments')
export class PaymentsController {
  private readonly logger = new Logger(PaymentsController.name);

  constructor(
    private readonly paymentsService: PaymentsService,
    private readonly configService: ConfigService,
  ) {}

  private getAllowedOrigins(): string[] {
    const allowed = (this.configService.get<string>('ALLOWED_ORIGINS') || '')
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean);
    const frontendUrl = this.configService.get<string>('FRONTEND_URL')?.trim();
    if (frontendUrl) allowed.push(frontendUrl);
    return allowed;
  }

  private buildReturnTarget(
    outcome: PaymentReturnOutcome,
    query: Record<string, any>,
  ): { url: string; isMobile: boolean } {
    const params = new URLSearchParams();
    const externalRef = query.external_reference || query.orderId;
    const paymentId = query.payment_id || query.collection_id;
    const status = query.status || query.collection_status;

    if (externalRef) params.set('external_reference', String(externalRef));
    if (paymentId) params.set('payment_id', String(paymentId));
    if (status) params.set('status', String(status));

    const requestedReturnUrl =
      typeof query.returnUrl === 'string' ? query.returnUrl.trim() : '';
    const allowedOrigins = this.getAllowedOrigins();
    const hasSafeReturnUrl = isAllowedMobileReturnUrl(
      requestedReturnUrl,
      allowedOrigins,
    );
    const isMobile =
      query.platform === 'mobile' ||
      (hasSafeReturnUrl && isCustomMobileScheme(requestedReturnUrl));

    if (isMobile) {
      const defaultMobileBase = (
        this.configService.get<string>('MOBILE_PAYMENT_RETURN_URL') ||
        'deliverypro://payments'
      ).trim();
      const baseReturnUrl = hasSafeReturnUrl
        ? requestedReturnUrl
        : defaultMobileBase;
      return {
        url: buildMobilePaymentTargetUrl(baseReturnUrl, outcome, params),
        isMobile: true,
      };
    }

    const frontendUrl = (
      this.configService.get<string>('FRONTEND_URL') || 'http://localhost:5173'
    ).replace(/\/+$/, '');
    const baseWebUrl = hasSafeReturnUrl
      ? requestedReturnUrl
      : `${frontendUrl}/payments`;

    return {
      url: buildMobilePaymentTargetUrl(baseWebUrl, outcome, params),
      isMobile: false,
    };
  }

  private sendReturnResponse(
    outcome: PaymentReturnOutcome,
    query: Record<string, any>,
    res: any,
  ) {
    const { url, isMobile } = this.buildReturnTarget(outcome, query);

    if (isMobile && query.bridge === 'html') {
      const nonce = crypto.randomBytes(16).toString('base64');
      const html = buildPaymentMobileBridgeHtml(nonce, url, outcome);
      return res
        .status(HttpStatus.OK)
        .setHeader('Content-Type', 'text/html; charset=utf-8')
        .setHeader('Cache-Control', 'no-store, no-cache, must-revalidate')
        .setHeader(
          'Content-Security-Policy',
          `default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'`,
        )
        .send(html);
    }

    return res.redirect(302, url);
  }

  private async trySyncReturnedPayment(query: Record<string, any>) {
    const paymentId = query.payment_id || query.collection_id;
    const externalRef = query.external_reference || query.orderId;
    if (!paymentId || String(paymentId) === 'null') return;

    try {
      await this.paymentsService.verifyPayment(
        String(paymentId),
        externalRef ? String(externalRef) : undefined,
      );
    } catch (error) {
      this.logger.warn(
        `No se pudo sincronizar el pago ${paymentId} en la redirección: ${(error as Error).message}`,
      );
    }
  }

  @Public()
  @Get('methods')
  @ApiOperation({
    summary:
      'Consultar los métodos de pago habilitados en el servidor (MercadoPago y Efectivo Contraentrega)',
  })
  getPaymentMethods() {
    return this.paymentsService.getPaymentMethodsConfig();
  }

  @Public()
  @Post('webhook')
  @HttpCode(200)
  @ApiOperation({ summary: 'Recibir notificaciones Webhook de MercadoPago' })
  async webhook(
    @Body() body: any,
    @Query() query: any,
    @Headers() headers: Record<string, string | string[] | undefined> = {},
  ) {
    this.logger.log(
      `Webhook recibido de MercadoPago: query=${JSON.stringify(query)} body=${JSON.stringify(body)}`,
    );

    try {
      // Soporta Webhooks v2 (body.data.id / body.type) e IPN v1 (query['data.id'] / query.topic)
      const paymentId =
        body?.data?.id || query?.['data.id'] || query?.id || body?.id;
      const type = body?.type || query?.type || query?.topic || body?.topic;

      const rawSig = headers['x-signature'];
      const rawReqId = headers['x-request-id'];
      const xSignature = Array.isArray(rawSig) ? rawSig[0] : rawSig;
      const xRequestId = Array.isArray(rawReqId) ? rawReqId[0] : rawReqId;

      if (
        !this.paymentsService.verifyWebhookSignature({
          xSignature,
          xRequestId,
          dataId: paymentId ? String(paymentId) : undefined,
        })
      ) {
        this.logger.warn(
          `Firma de Webhook MercadoPago inválida (x-request-id=${xRequestId ?? 'n/a'}). Notificación ignorada.`,
        );
        return { received: true, verified: false };
      }

      if (type === 'payment' && paymentId) {
        const result = await this.paymentsService.verifyPayment(
          String(paymentId),
        );
        this.logger.log(
          `Pago verificado vía webhook: Order ${result.orderId}, Status: ${result.status}, MP: ${result.mpStatus}`,
        );
      }

      // MercadoPago exige responder 200 OK rápidamente para no reintentar indefinidamente
      return { received: true };
    } catch (error) {
      this.logger.error('Error procesando webhook de MercadoPago', error);
      return { received: true };
    }
  }

  @Public()
  @Get('success')
  @ApiOperation({
    summary:
      'Redirección de pago exitoso hacia Web o app móvil (deliverypro://)',
  })
  async paymentSuccess(@Query() query: Record<string, any>, @Res() res: any) {
    await this.trySyncReturnedPayment(query);
    return this.sendReturnResponse('success', query, res);
  }

  @Public()
  @Get('failure')
  @ApiOperation({
    summary:
      'Redirección de pago fallido hacia Web o app móvil (deliverypro://)',
  })
  async paymentFailure(@Query() query: Record<string, any>, @Res() res: any) {
    await this.trySyncReturnedPayment(query);
    return this.sendReturnResponse('failure', query, res);
  }

  @Public()
  @Get('pending')
  @ApiOperation({
    summary:
      'Redirección de pago pendiente hacia Web o app móvil (deliverypro://)',
  })
  async paymentPending(@Query() query: Record<string, any>, @Res() res: any) {
    await this.trySyncReturnedPayment(query);
    return this.sendReturnResponse('pending', query, res);
  }
}
