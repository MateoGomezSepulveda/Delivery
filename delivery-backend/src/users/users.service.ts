import {
  Injectable,
  BadRequestException,
  ConflictException,
  NotFoundException,
  UnauthorizedException,
  Optional,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { User, UserDocument } from './schema/users.schema';
import { CreateUserDto } from './dto/create-user.dto';
import * as bcrypt from 'bcrypt';
import { UpdateUserDto } from './dto/update-user.dto';
import { DeleteAccountDto } from './dto/delete-account.dto';
import { PaginationQueryDto } from 'src/common/dto/pagination-query.dto';
import { normalizePhoneNumber } from 'src/common/utils/phone.util';
import { Role } from 'src/auth/roles.enum';
import { UploadsService } from 'src/uploads/uploads.service';
import {
  RefreshToken,
  RefreshTokenDocument,
} from '../auth/schemas/refresh-token.schema';
import {
  EmailVerification,
  EmailVerificationDocument,
} from '../auth/schemas/email-verification.schema';
import {
  PasswordReset,
  PasswordResetDocument,
} from '../auth/schemas/password-reset.schema';
import { Address } from '../addresses/schemas/address.schema';
import { Cart, CartDocument } from '../cart/schemas/cart.schema';
import {
  DeliveryProfile,
  DeliveryProfileDocument,
} from '../delivery/schemas/delivery-profile.schema';
import { Order, OrderDocument } from '../orders/schemas/order.schema';
import { OrderStatus } from '../orders/order-status.enum';

const ACTIVE_ORDER_STATUSES_BLOCKING_DELETION: OrderStatus[] = [
  OrderStatus.PAID,
  OrderStatus.CONFIRMED,
  OrderStatus.PREPARING,
  OrderStatus.OUT_FOR_DELIVERY,
];

@Injectable()
export class UsersService {
  constructor(
    @InjectModel(User.name) private userModel: Model<UserDocument>,
    @Optional() private readonly uploadsService?: UploadsService,
    @Optional()
    @InjectModel(RefreshToken.name)
    private readonly refreshTokenModel?: Model<RefreshTokenDocument>,
    @Optional()
    @InjectModel(EmailVerification.name)
    private readonly emailVerificationModel?: Model<EmailVerificationDocument>,
    @Optional()
    @InjectModel(PasswordReset.name)
    private readonly passwordResetModel?: Model<PasswordResetDocument>,
    @Optional()
    @InjectModel(Address.name)
    private readonly addressModel?: Model<Address>,
    @Optional()
    @InjectModel(Cart.name)
    private readonly cartModel?: Model<CartDocument>,
    @Optional()
    @InjectModel(DeliveryProfile.name)
    private readonly deliveryProfileModel?: Model<DeliveryProfileDocument>,
    @Optional()
    @InjectModel(Order.name)
    private readonly orderModel?: Model<OrderDocument>,
  ) {}

  private escapeRegex(value: string): string {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  private buildUserIdCandidates(
    userId: string,
    objectId?: Types.ObjectId | string,
  ): Array<string | Types.ObjectId> {
    const candidates: Array<string | Types.ObjectId> = [userId];
    if (objectId && String(objectId) !== userId) {
      candidates.push(objectId);
    }
    if (Types.ObjectId.isValid(userId)) {
      candidates.push(new Types.ObjectId(userId));
    }
    return candidates;
  }

  async findAll(paginationQuery: PaginationQueryDto) {
    const { page = 1, limit = 10, search } = paginationQuery;

    const skip = (page - 1) * limit;

    const baseFilter: Record<string, unknown> = {
      isDeleted: { $ne: true },
    };

    const filter = search
      ? {
          ...baseFilter,
          $or: [
            { name: { $regex: search, $options: 'i' } },
            { email: { $regex: search, $options: 'i' } },
          ],
        }
      : baseFilter;

    const users = await this.userModel
      .find(filter)
      .limit(limit)
      .skip(skip)
      .select('-password');

    const total = await this.userModel.countDocuments(filter);

    return {
      data: users,
      meta: {
        total,
        page,
        lastPage: Math.ceil(total / limit),
      },
    };
  }

  async create(
    userData: CreateUserDto,
    options?: { isEmailVerified?: boolean },
  ) {
    const normalizedEmail = userData.email.trim().toLowerCase();
    const existingUser = await this.findByEmail(normalizedEmail);
    if (existingUser) {
      throw new ConflictException(
        'Ya existe una cuenta registrada con este correo electrónico.',
      );
    }

    const hashedPassword = await bcrypt.hash(userData.password, 10);

    let normalizedPhone: string | undefined = undefined;
    if (userData.phone !== undefined) {
      const parsedPhone = normalizePhoneNumber(userData.phone);
      if (!parsedPhone) {
        throw new BadRequestException(
          'Ingresa un número de celular válido (ej. 300 123 4567 o +57 300 123 4567).',
        );
      }
      normalizedPhone = parsedPhone;
    }

    const newUser = new this.userModel({
      ...userData,
      ...(normalizedPhone ? { phone: normalizedPhone } : {}),
      email: normalizedEmail,
      password: hashedPassword,
      authProviders: ['local'],
      isEmailVerified: options?.isEmailVerified ?? true,
      isPhoneVerified: false,
    });
    const saved = await newUser.save();
    const { password, ...result } = saved.toObject();
    return result;
  }

  async createOAuthUser(data: {
    name: string;
    email: string;
    provider: 'google' | 'facebook';
    providerId: string;
    avatarUrl?: string | null;
  }) {
    const normalizedEmail = data.email.trim().toLowerCase();
    const providerField =
      data.provider === 'google' ? 'googleId' : 'facebookId';

    const newUser = new this.userModel({
      name: data.name.trim() || 'Usuario DeliveryPro',
      email: normalizedEmail,
      role: Role.CLIENT,
      isEmailVerified: true,
      [providerField]: data.providerId,
      authProviders: [data.provider],
      ...(data.avatarUrl ? { avatarUrl: data.avatarUrl } : {}),
    });

    const saved = await newUser.save();
    const { password, ...result } = saved.toObject();
    return result;
  }

  async findOne(id: string) {
    return this.userModel.findById(id).select('-password').exec();
  }

  async findByIdWithAuth(id: string) {
    return this.userModel.findById(id).exec();
  }

  async findByGoogleId(googleId: string) {
    return this.userModel.findOne({ googleId }).select('-password').exec();
  }

  async findByFacebookId(facebookId: string) {
    return this.userModel.findOne({ facebookId }).select('-password').exec();
  }

  async linkOAuthProvider(
    id: string,
    provider: 'google' | 'facebook',
    providerId: string,
    options?: { avatarUrl?: string | null; markEmailVerified?: boolean },
  ) {
    const providerField = provider === 'google' ? 'googleId' : 'facebookId';
    const setFields: Record<string, unknown> = {
      [providerField]: providerId,
    };

    if (options?.markEmailVerified) {
      setFields.isEmailVerified = true;
    }
    if (options?.avatarUrl) {
      setFields.avatarUrl = options.avatarUrl;
    }

    return this.userModel
      .findByIdAndUpdate(
        id,
        {
          $set: setFields,
          $addToSet: { authProviders: provider },
        },
        { new: true },
      )
      .select('-password');
  }

  async unlinkOAuthProvider(id: string, provider: 'google' | 'facebook') {
    const providerField = provider === 'google' ? 'googleId' : 'facebookId';

    return this.userModel
      .findByIdAndUpdate(
        id,
        {
          $unset: { [providerField]: '' },
          $pull: { authProviders: provider },
        },
        { new: true },
      )
      .select('-password');
  }

  async update(id: string, updateData: UpdateUserDto) {
    if (updateData.role) {
      delete updateData.role;
    }

    const payloadToUpdate: Record<string, unknown> = { ...updateData };

    if (updateData.email) {
      const normalizedEmail = updateData.email.trim().toLowerCase();
      const userWithEmail = await this.findByEmail(normalizedEmail);

      if (userWithEmail && userWithEmail._id.toString() !== id) {
        throw new BadRequestException(
          'Este correo ya esta registrado en otra cuenta',
        );
      }

      payloadToUpdate.email = normalizedEmail;
      if (!userWithEmail) {
        payloadToUpdate.isEmailVerified = false;
      }
    }

    let existingUserCache: UserDocument | null | undefined;
    const getExistingUser = async () => {
      if (existingUserCache !== undefined) return existingUserCache;
      existingUserCache =
        typeof this.userModel.findById === 'function'
          ? await this.findOne(id)
          : null;
      return existingUserCache;
    };

    if (updateData.phone !== undefined) {
      const normalizedPhone = normalizePhoneNumber(updateData.phone);
      if (!normalizedPhone) {
        throw new BadRequestException(
          'Ingresa un número de celular válido (ej. 300 123 4567 o +57 300 123 4567).',
        );
      }

      const existingUser = await getExistingUser();
      payloadToUpdate.phone = normalizedPhone;
      if (!existingUser || existingUser.phone !== normalizedPhone) {
        payloadToUpdate.isPhoneVerified = false;
      }
    }

    let previousAvatarUrl: string | null = null;
    if (updateData.avatarUrl !== undefined && this.uploadsService) {
      const existingUser = await getExistingUser();
      if (
        existingUser?.avatarUrl &&
        existingUser.avatarUrl !== updateData.avatarUrl
      ) {
        previousAvatarUrl = existingUser.avatarUrl;
      }
    }

    if (updateData.password) {
      payloadToUpdate.password = await bcrypt.hash(updateData.password, 10);
      const updated = await this.userModel
        .findByIdAndUpdate(
          id,
          {
            $set: payloadToUpdate,
            $addToSet: { authProviders: 'local' },
          },
          { new: true },
        )
        .select('-password');
      if (previousAvatarUrl) {
        await this.uploadsService?.deleteFile(previousAvatarUrl);
      }
      return updated;
    }

    const updated = await this.userModel
      .findByIdAndUpdate(id, payloadToUpdate, { new: true })
      .select('-password');

    if (previousAvatarUrl) {
      await this.uploadsService?.deleteFile(previousAvatarUrl);
    }

    return updated;
  }

  async remove(id: string) {
    const existingUser = await this.userModel.findById(id).exec();
    if (!existingUser) {
      throw new NotFoundException('Usuario no encontrado.');
    }

    const userIdCandidates = this.buildUserIdCandidates(id, existingUser._id);
    await Promise.all([
      this.refreshTokenModel?.deleteMany({ user: { $in: userIdCandidates } }),
      this.emailVerificationModel?.deleteMany({
        user: { $in: userIdCandidates },
      }),
      this.passwordResetModel?.deleteMany({ user: { $in: userIdCandidates } }),
    ]);

    if (existingUser.avatarUrl) {
      await this.uploadsService?.deleteFile(existingUser.avatarUrl);
    }

    return this.userModel.findByIdAndDelete(id);
  }

  async registerFcmToken(userId: string, rawToken: string) {
    const token = rawToken?.trim();
    if (!token) {
      throw new BadRequestException('El token FCM no puede estar vacío.');
    }

    // Evita enviar notificaciones de otro usuario si el dispositivo cambió de cuenta
    if (typeof this.userModel.updateMany === 'function') {
      await this.userModel.updateMany(
        { _id: { $ne: userId }, fcmTokens: token },
        { $pull: { fcmTokens: token } },
      );
    }

    const updated = await this.userModel
      .findOneAndUpdate(
        { _id: userId, isDeleted: { $ne: true } },
        { $addToSet: { fcmTokens: token } },
        { new: true },
      )
      .select('-password');

    if (!updated) {
      throw new NotFoundException('Usuario no encontrado.');
    }

    const fcmTokens = updated.fcmTokens ?? [];
    return {
      fcmTokens,
      count: fcmTokens.length,
    };
  }

  async removeFcmToken(userId: string, rawToken: string) {
    const token = rawToken?.trim();
    if (!token) {
      throw new BadRequestException('El token FCM no puede estar vacío.');
    }

    const updated = await this.userModel
      .findOneAndUpdate(
        { _id: userId, isDeleted: { $ne: true } },
        { $pull: { fcmTokens: token } },
        { new: true },
      )
      .select('-password');

    if (!updated) {
      throw new NotFoundException('Usuario no encontrado.');
    }

    const fcmTokens = updated.fcmTokens ?? [];
    return {
      fcmTokens,
      count: fcmTokens.length,
    };
  }

  async removeInvalidFcmTokens(tokens: string[]) {
    const cleanTokens = Array.from(
      new Set(tokens.map((t) => t?.trim()).filter(Boolean)),
    );
    if (cleanTokens.length === 0) return;

    await this.userModel.updateMany(
      { fcmTokens: { $in: cleanTokens } },
      { $pull: { fcmTokens: { $in: cleanTokens } } },
    );
  }

  async deleteOwnAccount(userId: string, dto?: DeleteAccountDto) {
    const user = await this.userModel.findById(userId).exec();
    if (!user || user.isDeleted) {
      throw new NotFoundException('Usuario no encontrado.');
    }

    if (user.role === Role.ADMIN) {
      const otherAdmins = await this.userModel.countDocuments({
        role: Role.ADMIN,
        isDeleted: { $ne: true },
        _id: { $ne: user._id },
      });
      if (otherAdmins === 0) {
        throw new BadRequestException(
          'No puedes eliminar la única cuenta de administrador activa.',
        );
      }
    }

    if (dto?.password && user.password) {
      const validPassword = await bcrypt.compare(dto.password, user.password);
      if (!validPassword) {
        throw new UnauthorizedException(
          'La contraseña ingresada es incorrecta.',
        );
      }
    }

    const userIdCandidates = this.buildUserIdCandidates(userId, user._id);

    if (this.orderModel) {
      const activeOrdersFilter: Record<string, unknown> = {
        $or: [
          { userId: { $in: userIdCandidates } },
          { deliveryId: { $in: userIdCandidates } },
        ],
        status: { $in: ACTIVE_ORDER_STATUSES_BLOCKING_DELETION },
      };
      const activeOrdersCount =
        await this.orderModel.countDocuments(activeOrdersFilter);

      if (activeOrdersCount > 0) {
        throw new ConflictException(
          'No puedes eliminar tu cuenta mientras tengas pedidos activos en curso.',
        );
      }
    }

    const userFilterByUser: Record<string, unknown> = {
      user: { $in: userIdCandidates },
    };
    const userFilterByUserId: Record<string, unknown> = {
      userId: { $in: userIdCandidates },
    };

    await Promise.all([
      this.refreshTokenModel?.deleteMany(userFilterByUser),
      this.emailVerificationModel?.deleteMany(userFilterByUser),
      this.passwordResetModel?.deleteMany(userFilterByUser),
      this.addressModel?.deleteMany(userFilterByUserId),
      this.cartModel?.deleteMany(userFilterByUserId),
      this.deliveryProfileModel?.deleteMany(userFilterByUserId),
    ]);

    if (user.avatarUrl) {
      await this.uploadsService?.deleteFile(user.avatarUrl);
    }

    const deletedAt = new Date();
    const anonymizedEmail = `deleted_${user._id.toString()}_${deletedAt.getTime()}@deleted.deliverypro.local`;

    await this.userModel.findByIdAndUpdate(userId, {
      $set: {
        name: 'Cuenta eliminada',
        email: anonymizedEmail,
        role: Role.CLIENT,
        avatarUrl: null,
        fcmTokens: [],
        authProviders: [],
        isEmailVerified: false,
        isPhoneVerified: false,
        isDeleted: true,
        deletedAt,
        deletionReason: dto?.reason?.trim() || null,
      },
      $unset: {
        password: '',
        phone: '',
        googleId: '',
        facebookId: '',
      },
    });

    return {
      deleted: true,
      deletedAt: deletedAt.toISOString(),
      message:
        'Tu cuenta y datos personales han sido eliminados correctamente.',
    };
  }

  async findByEmail(email: string) {
    const normalized = email.trim();
    return this.userModel.findOne({
      email: { $regex: new RegExp(`^${this.escapeRegex(normalized)}$`, 'i') },
    });
  }

  async markEmailAsVerified(
    id: string,
    options?: { markPhoneVerified?: boolean },
  ) {
    const updateFields: Record<string, boolean> = { isEmailVerified: true };
    if (options?.markPhoneVerified) {
      updateFields.isPhoneVerified = true;
    }

    return this.userModel
      .findByIdAndUpdate(id, updateFields, { new: true })
      .select('-password');
  }

  async markPhoneAsVerified(id: string) {
    return this.userModel
      .findByIdAndUpdate(id, { isPhoneVerified: true }, { new: true })
      .select('-password');
  }

  async changeRole(id: string, role: Role) {
    return this.userModel
      .findByIdAndUpdate(id, { role }, { new: true })
      .select('-password');
  }
}
