import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';
import { User, UserSchema } from './schema/users.schema';
import { UploadsModule } from '../uploads/uploads.module';
import {
  RefreshToken,
  RefreshTokenSchema,
} from '../auth/schemas/refresh-token.schema';
import {
  EmailVerification,
  EmailVerificationSchema,
} from '../auth/schemas/email-verification.schema';
import {
  PasswordReset,
  PasswordResetSchema,
} from '../auth/schemas/password-reset.schema';
import { Address, AddressSchema } from '../addresses/schemas/address.schema';
import { Cart, CartSchema } from '../cart/schemas/cart.schema';
import {
  DeliveryProfile,
  DeliveryProfileSchema,
} from '../delivery/schemas/delivery-profile.schema';
import { Order, OrderSchema } from '../orders/schemas/order.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: User.name, schema: UserSchema },
      { name: RefreshToken.name, schema: RefreshTokenSchema },
      { name: EmailVerification.name, schema: EmailVerificationSchema },
      { name: PasswordReset.name, schema: PasswordResetSchema },
      { name: Address.name, schema: AddressSchema },
      { name: Cart.name, schema: CartSchema },
      { name: DeliveryProfile.name, schema: DeliveryProfileSchema },
      { name: Order.name, schema: OrderSchema },
    ]),
    UploadsModule,
  ],
  controllers: [UsersController],
  providers: [UsersService],
  exports: [UsersService],
})
export class UsersModule {}
