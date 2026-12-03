import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MaxLength, MinLength } from 'class-validator';

export class FcmTokenDto {
  @ApiProperty({
    example: 'cXyZ1234567890:APA91bF_example_device_push_token',
    description: 'Token de dispositivo Firebase Cloud Messaging (FCM)',
  })
  @IsString()
  @IsNotEmpty({ message: 'El token FCM es obligatorio.' })
  @MinLength(10, { message: 'El token FCM tiene un formato inválido.' })
  @MaxLength(512, { message: 'El token FCM supera la longitud permitida.' })
  token: string;
}
