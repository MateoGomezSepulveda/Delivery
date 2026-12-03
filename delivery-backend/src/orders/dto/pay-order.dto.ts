import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';

export class PayOrderDto {
  @ApiPropertyOptional({
    enum: ['web', 'mobile'],
    description:
      'Plataforma origen del pago para redirigir correctamente tras completar MercadoPago Checkout Pro.',
  })
  @IsOptional()
  @IsIn(['web', 'mobile'])
  platform?: 'web' | 'mobile';

  @ApiPropertyOptional({
    example: 'deliverypro://payments',
    description:
      'Prefijo de retorno autorizado para móvil (deliverypro://, exp://, exps:// o localhost).',
  })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  returnUrl?: string;
}
