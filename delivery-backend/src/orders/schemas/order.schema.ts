import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Types, Document } from 'mongoose';
import { Product } from 'src/products/schemas/product.schema';
import { User } from 'src/users/schema/users.schema';
import { OrderStatus } from '../order-status.enum';
import { PaymentMethod, PaymentStatus } from '../payment-method.enum';

export type OrderDocument = Order & Document;

@Schema()
export class OrderItem {
  @Prop({ type: Types.ObjectId, ref: Product.name })
  productId: string;

  @Prop()
  name: string;

  @Prop()
  quantity: number;

  @Prop()
  price: number;

  @Prop({ type: Number, default: 0 })
  costPrice?: number;
}

const OrderItemSchema = SchemaFactory.createForClass(OrderItem);

@Schema({ timestamps: true })
export class Order {
  @Prop({ type: Types.ObjectId, ref: User.name, required: true })
  userId: string;

  @Prop({ type: Types.ObjectId, ref: 'User' })
  deliveryId?: string;

  @Prop({ type: [OrderItemSchema], required: true })
  items: OrderItem[];

  @Prop()
  subtotal?: number;

  @Prop({ default: 0 })
  riderDiscount?: number;

  @Prop({ type: String, default: null })
  couponCode?: string | null;

  @Prop({ default: 0 })
  couponDiscount?: number;

  @Prop({ type: Number, default: 0 })
  deliveryFee?: number;

  @Prop({ required: true })
  total: number;

  @Prop({ type: Number, default: 0 })
  totalCost?: number;

  @Prop({ type: Number, default: 0 })
  netProfit?: number;

  @Prop()
  address: string;

  @Prop({
    type: String,
    enum: OrderStatus,
    default: OrderStatus.PENDING,
  })
  status: OrderStatus;

  @Prop()
  paymentId?: string;

  @Prop()
  paymentUrl?: string;

  @Prop({
    type: String,
    enum: PaymentMethod,
    default: PaymentMethod.MERCADOPAGO,
  })
  paymentMethod: PaymentMethod;

  @Prop({
    type: String,
    enum: PaymentStatus,
    default: PaymentStatus.PENDING,
  })
  paymentStatus: PaymentStatus;

  @Prop({ type: Number, default: null })
  cashAmountGiven?: number | null;

  @Prop({ type: Number, default: 0 })
  changeDue?: number;

  @Prop({ type: Date, default: null })
  paidAt?: Date | null;

  @Prop({ type: Date, default: null })
  invoiceSentAt?: Date | null;
}

export const OrderSchema = SchemaFactory.createForClass(Order);
OrderSchema.index({ userId: 1, status: 1, createdAt: -1 });
OrderSchema.index({ status: 1, createdAt: -1 });
OrderSchema.index({ deliveryId: 1, status: 1 });
