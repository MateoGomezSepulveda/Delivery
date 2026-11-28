import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Cart, CartDocument } from './schemas/cart.schema';
import { ProductsService } from 'src/products/products.service';

@Injectable()
export class CartService {
  constructor(
    @InjectModel(Cart.name) private cartModel: Model<CartDocument>,
    private productsService: ProductsService,
  ) {}

  async getActiveCart(userId: string) {
    let cart = await this.cartModel
      .findOne({ userId, status: 'ACTIVE' })
      .populate('items.productId');
    if (!cart) {
      cart = new this.cartModel({ userId });
      await cart.save();
    }

    return cart;
  }

  async addProduct(userId: string, productId: string, quantity: number) {
    if (quantity <= 0) {
      throw new BadRequestException('La cantidad debe ser mayor a cero');
    }

    const product = await this.productsService.findOne(productId);
    if (!product) throw new NotFoundException('Product not found');

    if (!product.available)
      throw new NotFoundException('Product not available');

    const hasStockTracking = typeof product.stock === 'number';
    if (hasStockTracking && product.stock <= 0) {
      throw new BadRequestException(
        `El producto "${product.name || 'seleccionado'}" se encuentra agotado.`,
      );
    }

    const cart = await this.getActiveCart(userId);

    const itemIndex = cart.items.findIndex((item: any) => {
      const id = item.productId._id || item.productId;
      return id.toString() === productId;
    });

    const currentQty = itemIndex >= 0 ? cart.items[itemIndex].quantity : 0;
    const nextQty = currentQty + quantity;

    if (hasStockTracking && nextQty > product.stock) {
      throw new BadRequestException(
        `Stock insuficiente para "${product.name || 'este producto'}". Solo quedan ${product.stock} ${product.stock === 1 ? 'unidad' : 'unidades'} disponibles.`,
      );
    }

    if (itemIndex >= 0) {
      cart.items[itemIndex].quantity = nextQty;
      cart.items[itemIndex].price = product.price;
    } else {
      cart.items.push({
        productId,
        quantity,
        price: product.price,
      });
    }

    cart.total = cart.items.reduce(
      (sum, item) => sum + item.price * item.quantity,
      0,
    );

    const savedCart = await cart.save();
    if (typeof savedCart?.populate === 'function') {
      await savedCart.populate('items.productId');
    }
    return savedCart;
  }

  async updateItemQuantity(
    userId: string,
    productId: string,
    quantity: number,
  ) {
    if (!Number.isInteger(quantity) || quantity < 0) {
      throw new BadRequestException(
        'La cantidad debe ser un número entero mayor o igual a cero',
      );
    }

    const cart = await this.getActiveCart(userId);

    const itemIndex = cart.items.findIndex((item: any) => {
      const id = item.productId._id || item.productId;
      return id.toString() === productId;
    });

    if (itemIndex === -1) {
      throw new NotFoundException('El producto no se encuentra en tu carrito');
    }

    if (quantity === 0) {
      cart.items.splice(itemIndex, 1);
    } else {
      const currentQty = cart.items[itemIndex].quantity;

      if (quantity > currentQty) {
        const product = await this.productsService.findOne(productId);
        if (!product) throw new NotFoundException('Product not found');
        if (!product.available)
          throw new NotFoundException('Product not available');

        const hasStockTracking = typeof product.stock === 'number';
        if (hasStockTracking && quantity > product.stock) {
          throw new BadRequestException(
            `Stock insuficiente para "${product.name || 'este producto'}". Solo quedan ${product.stock} ${product.stock === 1 ? 'unidad' : 'unidades'} disponibles.`,
          );
        }

        cart.items[itemIndex].price = product.price;
      }

      cart.items[itemIndex].quantity = quantity;
    }

    cart.total = cart.items.reduce(
      (sum, item) => sum + item.price * item.quantity,
      0,
    );

    return cart.save();
  }

  async removeProduct(userId: string, productId: string) {
    const cart = await this.getActiveCart(userId);

    cart.items = cart.items.filter((item: any) => {
      const id = item.productId._id || item.productId;
      return id.toString() !== productId;
    });

    cart.total = cart.items.reduce(
      (sum, item) => sum + item.price * item.quantity,
      0,
    );

    return cart.save();
  }

  async clearCart(userId: string) {
    const cart = await this.getActiveCart(userId);
    cart.items = [];
    cart.total = 0; // Usamos 'total' en lugar de 'totalPrice'

    return cart.save();
  }

  async getCart(userId: string) {
    return this.getActiveCart(userId);
  }
}
