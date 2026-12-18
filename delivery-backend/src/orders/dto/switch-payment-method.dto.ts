import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsEnum, IsNumber, IsOptional, Min } from 'class-validator';
import { PaymentMethod } from '../payment-method.enum';

export class SwitchPaymentMethodDto {
  @ApiProperty({
    enum: PaymentMethod,
    example: PaymentMethod.CASH_ON_DELIVERY,
    description:
      'Nuevo método de pago para una orden pendiente o con pago fallido',
  })
  @IsEnum(PaymentMethod)
  paymentMethod: PaymentMethod;

  @ApiPropertyOptional({
    example: 100000,
    description:
      'Billete o monto en efectivo con el que pagará el cliente (opcional, solo CASH_ON_DELIVERY)',
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  cashAmountGiven?: number;
}
