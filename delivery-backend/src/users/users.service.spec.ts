import { Test, TestingModule } from '@nestjs/testing';
import { UsersService } from './users.service';
import { getModelToken } from '@nestjs/mongoose';
import { User } from './schema/users.schema';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { RefreshToken } from '../auth/schemas/refresh-token.schema';
import { EmailVerification } from '../auth/schemas/email-verification.schema';
import { PasswordReset } from '../auth/schemas/password-reset.schema';
import { Address } from '../addresses/schemas/address.schema';
import { Cart } from '../cart/schemas/cart.schema';
import { DeliveryProfile } from '../delivery/schemas/delivery-profile.schema';
import { Order } from '../orders/schemas/order.schema';
import { UploadsService } from '../uploads/uploads.service';
import { Role } from '../auth/roles.enum';

describe('UsersService', () => {
  let service: UsersService;

  // 1. "Mockeamos" (Simulamos) los métodos de Mongoose para no tocar la BD real
  const mockUserModel = {
    find: jest.fn().mockReturnThis(),
    limit: jest.fn().mockReturnThis(),
    skip: jest.fn().mockReturnThis(),
    select: jest.fn().mockResolvedValue([]),
    countDocuments: jest.fn().mockResolvedValue(0),
    findOne: jest.fn(),
    findById: jest.fn(),
    findByIdAndUpdate: jest.fn(),
    findOneAndUpdate: jest.fn(),
    findByIdAndDelete: jest.fn(),
    updateMany: jest.fn(),
  };

  const mockUploadsService = {
    deleteFile: jest.fn().mockResolvedValue(undefined),
  };

  const mockDeleteManyModel = () => ({
    deleteMany: jest.fn().mockResolvedValue({ deletedCount: 1 }),
  });

  const mockRefreshTokenModel = mockDeleteManyModel();
  const mockEmailVerificationModel = mockDeleteManyModel();
  const mockPasswordResetModel = mockDeleteManyModel();
  const mockAddressModel = mockDeleteManyModel();
  const mockCartModel = mockDeleteManyModel();
  const mockDeliveryProfileModel = mockDeleteManyModel();
  const mockOrderModel = {
    countDocuments: jest.fn().mockResolvedValue(0),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    mockOrderModel.countDocuments.mockResolvedValue(0);
    mockUserModel.countDocuments.mockResolvedValue(0);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UsersService,
        { provide: getModelToken(User.name), useValue: mockUserModel },
        { provide: UploadsService, useValue: mockUploadsService },
        {
          provide: getModelToken(RefreshToken.name),
          useValue: mockRefreshTokenModel,
        },
        {
          provide: getModelToken(EmailVerification.name),
          useValue: mockEmailVerificationModel,
        },
        {
          provide: getModelToken(PasswordReset.name),
          useValue: mockPasswordResetModel,
        },
        { provide: getModelToken(Address.name), useValue: mockAddressModel },
        { provide: getModelToken(Cart.name), useValue: mockCartModel },
        {
          provide: getModelToken(DeliveryProfile.name),
          useValue: mockDeliveryProfileModel,
        },
        { provide: getModelToken(Order.name), useValue: mockOrderModel },
      ],
    }).compile();

    service = module.get<UsersService>(UsersService);
  });

  it('debería estar definido', () => {
    expect(service).toBeDefined();
  });

  it('debería lanzar error si el email ya existe al actualizar', async () => {
    // Simulamos que findByEmail encuentra a otro usuario (ID diferente)
    mockUserModel.findOne.mockResolvedValue({ _id: 'otro_id_diferente' });

    const updateData = { email: 'existente@mail.com' };

    // Verificamos que al intentar actualizar, el servicio rechace la operación
    await expect(service.update('mi_id_real', updateData)).rejects.toThrow(
      BadRequestException,
    );
  });

  it('debería ignorar el cambio de rol', async () => {
    // Simulamos que el correo no existe
    mockUserModel.findOne.mockResolvedValue(null);
    // Simulamos el update
    mockUserModel.findByIdAndUpdate.mockReturnValue({
      select: jest.fn().mockResolvedValue({ name: 'Mateo' }),
    });

    const updateData = { role: 'ADMIN' as any }; // Intentamos inyectar el rol
    await service.update('mi_id_real', updateData);

    // Verificamos que la propiedad role fue borrada antes de actualizar
    expect(updateData.role).toBeUndefined();
  });

  it('debería marcar el correo como verificado con markEmailAsVerified', async () => {
    mockUserModel.findByIdAndUpdate.mockReturnValue({
      select: jest.fn().mockResolvedValue({
        _id: 'mi_id_real',
        isEmailVerified: true,
      }),
    });

    const result = await service.markEmailAsVerified('mi_id_real');

    expect(mockUserModel.findByIdAndUpdate).toHaveBeenCalledWith(
      'mi_id_real',
      { isEmailVerified: true },
      { new: true },
    );
    expect(result?.isEmailVerified).toBe(true);
  });

  it('debería persistir avatarUrl al actualizar el perfil de usuario', async () => {
    mockUserModel.findById.mockReturnValueOnce({
      select: jest.fn().mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          _id: 'mi_id_real',
          avatarUrl: null,
        }),
      }),
    });
    mockUserModel.findByIdAndUpdate.mockReturnValue({
      select: jest.fn().mockResolvedValue({
        _id: 'mi_id_real',
        avatarUrl: 'data:image/jpeg;base64,avatar123',
      }),
    });

    const result = await service.update('mi_id_real', {
      avatarUrl: 'data:image/jpeg;base64,avatar123',
    });

    expect(mockUserModel.findByIdAndUpdate).toHaveBeenCalledWith(
      'mi_id_real',
      { avatarUrl: 'data:image/jpeg;base64,avatar123' },
      { new: true },
    );
    expect(result?.avatarUrl).toBe('data:image/jpeg;base64,avatar123');
  });

  it('debería normalizar el celular colombiano a formato E.164 al actualizar y reiniciar isPhoneVerified', async () => {
    mockUserModel.findById.mockReturnValue({
      select: jest.fn().mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          _id: 'mi_id_real',
          phone: '+573001112233',
        }),
      }),
    });
    mockUserModel.findByIdAndUpdate.mockReturnValue({
      select: jest.fn().mockResolvedValue({
        _id: 'mi_id_real',
        phone: '+573009998877',
        isPhoneVerified: false,
      }),
    });

    const result = await service.update('mi_id_real', {
      phone: '300 999 8877',
    });

    expect(mockUserModel.findByIdAndUpdate).toHaveBeenCalledWith(
      'mi_id_real',
      { phone: '+573009998877', isPhoneVerified: false },
      { new: true },
    );
    expect(result?.phone).toBe('+573009998877');
  });

  it('debería rechazar números de celular con formato inválido al actualizar', async () => {
    await expect(
      service.update('mi_id_real', { phone: '12345' }),
    ).rejects.toThrow(BadRequestException);
  });

  describe('FCM Tokens', () => {
    it('registra un token FCM evitando duplicados y removiéndolo de otras cuentas', async () => {
      mockUserModel.updateMany.mockResolvedValueOnce({ modifiedCount: 1 });
      mockUserModel.findOneAndUpdate.mockReturnValueOnce({
        select: jest.fn().mockResolvedValue({
          _id: 'user-1',
          fcmTokens: ['fcm-token-abc-12345'],
        }),
      });

      const res = await service.registerFcmToken(
        'user-1',
        '  fcm-token-abc-12345  ',
      );

      expect(mockUserModel.updateMany).toHaveBeenCalledWith(
        { _id: { $ne: 'user-1' }, fcmTokens: 'fcm-token-abc-12345' },
        { $pull: { fcmTokens: 'fcm-token-abc-12345' } },
      );
      expect(mockUserModel.findOneAndUpdate).toHaveBeenCalledWith(
        { _id: 'user-1', isDeleted: { $ne: true } },
        { $addToSet: { fcmTokens: 'fcm-token-abc-12345' } },
        { new: true },
      );
      expect(res).toEqual({
        fcmTokens: ['fcm-token-abc-12345'],
        count: 1,
      });
    });

    it('elimina un token FCM del usuario autenticado', async () => {
      mockUserModel.findOneAndUpdate.mockReturnValueOnce({
        select: jest.fn().mockResolvedValue({
          _id: 'user-1',
          fcmTokens: [],
        }),
      });

      const res = await service.removeFcmToken('user-1', 'fcm-token-abc-12345');

      expect(mockUserModel.findOneAndUpdate).toHaveBeenCalledWith(
        { _id: 'user-1', isDeleted: { $ne: true } },
        { $pull: { fcmTokens: 'fcm-token-abc-12345' } },
        { new: true },
      );
      expect(res).toEqual({ fcmTokens: [], count: 0 });
    });

    it('lanza NotFoundException al registrar token en usuario inexistente', async () => {
      mockUserModel.updateMany.mockResolvedValueOnce({ modifiedCount: 0 });
      mockUserModel.findOneAndUpdate.mockReturnValueOnce({
        select: jest.fn().mockResolvedValue(null),
      });

      await expect(
        service.registerFcmToken('no-existe', 'fcm-token-abc-12345'),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('deleteOwnAccount (DELETE /users/me)', () => {
    it('anonimiza la cuenta, revoca tokens y limpia datos personales y avatar en S3', async () => {
      const hashedPassword = await bcrypt.hash('Secret123!', 4);
      mockUserModel.findById.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue({
          _id: '64a000000000000000000001',
          name: 'Mateo',
          email: 'mateo@test.com',
          role: Role.CLIENT,
          password: hashedPassword,
          avatarUrl: 'https://bucket.s3.amazonaws.com/avatars/old.jpg',
          isDeleted: false,
        }),
      });
      mockOrderModel.countDocuments.mockResolvedValueOnce(0);
      mockUserModel.findByIdAndUpdate.mockResolvedValueOnce({});

      const result = await service.deleteOwnAccount(
        '64a000000000000000000001',
        { password: 'Secret123!', reason: 'Prueba Play Store' },
      );

      expect(result.deleted).toBe(true);
      expect(mockRefreshTokenModel.deleteMany).toHaveBeenCalled();
      expect(mockEmailVerificationModel.deleteMany).toHaveBeenCalled();
      expect(mockPasswordResetModel.deleteMany).toHaveBeenCalled();
      expect(mockAddressModel.deleteMany).toHaveBeenCalled();
      expect(mockCartModel.deleteMany).toHaveBeenCalled();
      expect(mockDeliveryProfileModel.deleteMany).toHaveBeenCalled();
      expect(mockUploadsService.deleteFile).toHaveBeenCalledWith(
        'https://bucket.s3.amazonaws.com/avatars/old.jpg',
      );
      expect(mockUserModel.findByIdAndUpdate).toHaveBeenCalledWith(
        '64a000000000000000000001',
        expect.objectContaining({
          $set: expect.objectContaining({
            name: 'Cuenta eliminada',
            isDeleted: true,
            fcmTokens: [],
            authProviders: [],
            deletionReason: 'Prueba Play Store',
          }),
          $unset: expect.objectContaining({
            password: '',
            phone: '',
            googleId: '',
            facebookId: '',
          }),
        }),
      );
    });

    it('rechaza eliminación con ConflictException si existen pedidos activos en curso', async () => {
      mockUserModel.findById.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue({
          _id: '64a000000000000000000001',
          role: Role.CLIENT,
          isDeleted: false,
        }),
      });
      mockOrderModel.countDocuments.mockResolvedValueOnce(1);

      await expect(
        service.deleteOwnAccount('64a000000000000000000001'),
      ).rejects.toThrow(ConflictException);
      expect(mockUserModel.findByIdAndUpdate).not.toHaveBeenCalled();
    });

    it('rechaza eliminación con UnauthorizedException si la contraseña opcional es incorrecta', async () => {
      const hashedPassword = await bcrypt.hash('Correct123!', 4);
      mockUserModel.findById.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue({
          _id: '64a000000000000000000001',
          role: Role.CLIENT,
          password: hashedPassword,
          isDeleted: false,
        }),
      });

      await expect(
        service.deleteOwnAccount('64a000000000000000000001', {
          password: 'WrongPassword!',
        }),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('impide eliminar la única cuenta de administrador activa', async () => {
      mockUserModel.findById.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue({
          _id: '64a000000000000000000099',
          role: Role.ADMIN,
          isDeleted: false,
        }),
      });
      mockUserModel.countDocuments.mockResolvedValueOnce(0);

      await expect(
        service.deleteOwnAccount('64a000000000000000000099'),
      ).rejects.toThrow(BadRequestException);
    });
  });
});
