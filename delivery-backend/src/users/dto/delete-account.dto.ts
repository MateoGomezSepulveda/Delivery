import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';

export class DeleteAccountDto {
  @ApiPropertyOptional({
    description:
      'Contraseña actual para confirmación adicional (opcional; si se envía y la cuenta tiene clave local, se valida).',
  })
  @IsOptional()
  @IsString()
  password?: string;

  @ApiPropertyOptional({
    example: 'Ya no utilizo la aplicación',
    description: 'Motivo opcional de eliminación de la cuenta',
  })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  reason?: string;
}
