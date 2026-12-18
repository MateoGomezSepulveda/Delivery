import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Coupon, CouponDocument, DiscountType } from './schemas/coupon.schema';
import { CreateCouponDto } from './dto/create-coupon.dto';
import { UpdateCouponDto } from './dto/update-coupon.dto';
import { ApplyCouponDto } from './dto/apply-coupon.dto';

@Injectable()
export class CouponsService {
  constructor(
    @InjectModel(Coupon.name)
    private readonly couponModel: Model<CouponDocument>,
  ) {}

  private normalizeCouponCode(rawCode: string): string {
    return String(rawCode || '')
      .trim()
      .replace(/\s+/g, '')
      .toUpperCase();
  }

  private escapeRegex(value: string): string {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  private async findCouponByCode(
    rawCode: string,
  ): Promise<CouponDocument | null> {
    const normalizedCode = this.normalizeCouponCode(rawCode);
    if (!normalizedCode) return null;

    const exact = await this.couponModel.findOne({ code: normalizedCode });
    if (exact) return exact;

    // Respaldo tolerante a mayúsculas/minúsculas o espacios accidentales en registros antiguos
    const trimmed = String(rawCode || '').trim();
    if (trimmed) {
      return this.couponModel.findOne({
        code: {
          $regex: `^\\s*${this.escapeRegex(trimmed)}\\s*$`,
          $options: 'i',
        },
      });
    }
    return null;
  }

  async create(dto: CreateCouponDto): Promise<Coupon> {
    const normalizedCode = this.normalizeCouponCode(dto.code);
    if (!normalizedCode) {
      throw new BadRequestException(
        'El código del cupón no puede estar vacío.',
      );
    }

    if (
      dto.discountType === DiscountType.PERCENTAGE &&
      dto.discountValue > 100
    ) {
      throw new BadRequestException(
        'El porcentaje de descuento no puede ser mayor a 100%.',
      );
    }

    const existing = await this.couponModel.findOne({ code: normalizedCode });
    if (existing) {
      throw new ConflictException(
        `Ya existe un cupón con el código "${normalizedCode}".`,
      );
    }

    const coupon = new this.couponModel({
      ...dto,
      code: normalizedCode,
      maxDiscountAmount:
        dto.maxDiscountAmount && dto.maxDiscountAmount > 0
          ? dto.maxDiscountAmount
          : undefined,
      usageLimit:
        dto.usageLimit && dto.usageLimit >= 1 ? dto.usageLimit : undefined,
      expirationDate: new Date(dto.expirationDate),
    });

    return coupon.save();
  }

  async findAll(): Promise<Coupon[]> {
    return this.couponModel.find().sort({ createdAt: -1 }).exec();
  }

  async findOne(id: string): Promise<CouponDocument> {
    const coupon = await this.couponModel.findById(id).exec();
    if (!coupon) {
      throw new NotFoundException('Cupón no encontrado.');
    }
    return coupon;
  }

  async update(id: string, dto: UpdateCouponDto): Promise<Coupon> {
    const coupon = await this.findOne(id);

    const targetType = dto.discountType ?? coupon.discountType;
    const targetValue = dto.discountValue ?? coupon.discountValue;

    if (targetType === DiscountType.PERCENTAGE && targetValue > 100) {
      throw new BadRequestException(
        'El porcentaje de descuento no puede ser mayor a 100%.',
      );
    }

    if (dto.code) {
      const normalizedCode = this.normalizeCouponCode(dto.code);
      if (normalizedCode !== coupon.code) {
        const duplicate = await this.couponModel.findOne({
          code: normalizedCode,
          _id: { $ne: id },
        });
        if (duplicate) {
          throw new ConflictException(
            `Ya existe otro cupón con el código "${normalizedCode}".`,
          );
        }
      }
      dto.code = normalizedCode;
    }

    const nextFields: Record<string, unknown> = { ...dto };
    if (dto.expirationDate) {
      nextFields.expirationDate = new Date(dto.expirationDate);
    }
    if (dto.maxDiscountAmount === null || dto.maxDiscountAmount === 0) {
      nextFields.maxDiscountAmount = undefined;
    }
    if (dto.usageLimit === null) {
      nextFields.usageLimit = undefined;
    }

    Object.assign(coupon, nextFields);

    return coupon.save();
  }

  async remove(id: string): Promise<{ message: string }> {
    const coupon = await this.findOne(id);
    await coupon.deleteOne();
    return { message: 'Cupón eliminado correctamente.' };
  }

  private async validateAndCalculate(
    userId: string,
    code: string,
    orderTotal: number,
  ) {
    const coupon = await this.findCouponByCode(code);

    if (!coupon) {
      throw new NotFoundException('El código de cupón ingresado no existe.');
    }

    if (!coupon.isActive) {
      throw new BadRequestException('Este cupón ya no está activo.');
    }

    if (new Date() > new Date(coupon.expirationDate)) {
      throw new BadRequestException('Este cupón ha expirado.');
    }

    if (coupon.usageLimit && coupon.usedCount >= coupon.usageLimit) {
      throw new BadRequestException(
        'Este cupón ha alcanzado su límite máximo de usos.',
      );
    }

    const alreadyUsed = coupon.usedBy?.some(
      (id) => id.toString() === userId.toString(),
    );
    if (alreadyUsed) {
      throw new BadRequestException(
        'Ya has utilizado este cupón anteriormente.',
      );
    }

    if (orderTotal < (coupon.minOrderAmount || 0)) {
      throw new BadRequestException(
        `El monto mínimo de compra para este cupón es de $${Number(coupon.minOrderAmount).toLocaleString('es-CO')} COP.`,
      );
    }

    let discountAmount = 0;
    if (coupon.discountType === DiscountType.PERCENTAGE) {
      discountAmount = (orderTotal * coupon.discountValue) / 100;
      if (
        coupon.maxDiscountAmount !== undefined &&
        coupon.maxDiscountAmount > 0
      ) {
        discountAmount = Math.min(discountAmount, coupon.maxDiscountAmount);
      }
    } else {
      discountAmount = coupon.discountValue;
    }

    // El descuento nunca puede superar el total del pedido
    discountAmount = Math.min(discountAmount, orderTotal);
    const roundedDiscount = Math.round(discountAmount);
    const finalTotal = Math.max(0, Math.round(orderTotal - roundedDiscount));

    return {
      coupon,
      result: {
        code: coupon.code,
        discountType: coupon.discountType,
        discountValue: coupon.discountValue,
        minOrderAmount: coupon.minOrderAmount ?? 0,
        maxDiscountAmount: coupon.maxDiscountAmount ?? undefined,
        originalTotal: orderTotal,
        discountAmount: roundedDiscount,
        finalTotal,
      },
    };
  }

  async applyCoupon(userId: string, dto: ApplyCouponDto) {
    const { result } = await this.validateAndCalculate(
      userId,
      dto.code,
      dto.orderTotal,
    );
    return result;
  }

  async redeemCoupon(userId: string, code: string, orderTotal: number) {
    const { coupon, result } = await this.validateAndCalculate(
      userId,
      code,
      orderTotal,
    );

    coupon.usedCount = (coupon.usedCount || 0) + 1;
    coupon.usedBy = coupon.usedBy || [];
    coupon.usedBy.push(new Types.ObjectId(userId));
    await coupon.save();

    return result;
  }

  async releaseCoupon(userId: string, code: string): Promise<void> {
    const coupon = await this.findCouponByCode(code);
    if (!coupon) return;

    const hadUser = coupon.usedBy?.some(
      (id) => id.toString() === userId.toString(),
    );
    if (!hadUser) return;

    coupon.usedBy = coupon.usedBy.filter(
      (id) => id.toString() !== userId.toString(),
    );
    coupon.usedCount = Math.max(0, (coupon.usedCount || 0) - 1);
    await coupon.save();
  }
}
