import { Test, TestingModule } from '@nestjs/testing';
import { CartService } from './cart.service';
import { getModelToken } from '@nestjs/mongoose';
import { Cart } from './schemas/cart.schema';
import { ProductsService } from 'src/products/products.service';
import { BadRequestException, NotFoundException } from '@nestjs/common';

const mockFindOnePopulate = (returnValue: any) => ({
  populate: jest.fn().mockResolvedValue(returnValue),
});

describe('CartService', () => {
  let service: CartService;

  const mockCartModel = {
    findOne: jest.fn(),
  };

  const mockProductsService = {
    findOne: jest.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CartService,
        { provide: getModelToken(Cart.name), useValue: mockCartModel },
        { provide: ProductsService, useValue: mockProductsService },
      ],
    }).compile();

    service = module.get<CartService>(CartService);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('addProduct', () => {
    it('should throw BadRequestException if quantity <= 0', async () => {
      await expect(service.addProduct('user1', 'prod1', 0)).rejects.toThrow(
        BadRequestException,
      );
    });

    it('should throw NotFoundException if product does not exist', async () => {
      mockProductsService.findOne.mockResolvedValue(null);

      await expect(service.addProduct('user1', 'prod1', 2)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('should throw NotFoundException if product is not available', async () => {
      mockProductsService.findOne.mockResolvedValue({
        _id: 'prod1',
        price: 10,
        available: false,
      });

      await expect(service.addProduct('user1', 'prod1', 2)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('should add a new item if product is not already in cart and populate productId', async () => {
      const product = {
        _id: 'prod1',
        name: 'Queso ortiz',
        image: 'https://cdn.example.com/queso.jpg',
        price: 10,
        available: true,
      };
      const cartWithSave: any = {
        userId: 'user1',
        items: [],
        total: 0,
        status: 'ACTIVE',
        populate: jest.fn().mockImplementation(async function (this: any) {
          this.items = this.items.map((item: any) =>
            item.productId === 'prod1' ? { ...item, productId: product } : item,
          );
          return this;
        }),
      };
      cartWithSave.save = jest.fn().mockResolvedValue(cartWithSave);

      mockProductsService.findOne.mockResolvedValue(product);
      mockCartModel.findOne.mockReturnValue(mockFindOnePopulate(cartWithSave));

      const result = await service.addProduct('user1', 'prod1', 2);

      expect(cartWithSave.items).toHaveLength(1);
      expect(cartWithSave.total).toBe(20);
      expect(cartWithSave.save).toHaveBeenCalled();
      expect(cartWithSave.populate).toHaveBeenCalledWith('items.productId');
      expect((result.items[0].productId as any).image).toBe(
        'https://cdn.example.com/queso.jpg',
      );
    });

    it('should increment quantity if product is already in cart', async () => {
      const product = { _id: 'prod1', price: 10, available: true };
      const cartWithSave = {
        userId: 'user1',
        items: [
          { productId: { toString: () => 'prod1' }, quantity: 1, price: 10 },
        ],
        total: 10,
        status: 'ACTIVE',
        save: jest.fn().mockResolvedValue(true),
      };

      mockProductsService.findOne.mockResolvedValue(product);
      mockCartModel.findOne.mockReturnValue(mockFindOnePopulate(cartWithSave));

      await service.addProduct('user1', 'prod1', 3);

      expect(cartWithSave.items[0].quantity).toBe(4);
      expect(cartWithSave.save).toHaveBeenCalled();
    });

    it('should reject adding more units than available stock', async () => {
      const product = {
        _id: 'prod1',
        name: 'Ron Viejo',
        price: 55000,
        available: true,
        stock: 3,
      };
      const cartWithSave = {
        userId: 'user1',
        items: [
          { productId: { toString: () => 'prod1' }, quantity: 2, price: 55000 },
        ],
        total: 110000,
        status: 'ACTIVE',
        save: jest.fn(),
      };

      mockProductsService.findOne.mockResolvedValue(product);
      mockCartModel.findOne.mockReturnValue(mockFindOnePopulate(cartWithSave));

      await expect(service.addProduct('user1', 'prod1', 2)).rejects.toThrow(
        BadRequestException,
      );
      expect(cartWithSave.save).not.toHaveBeenCalled();
    });
  });

  describe('updateItemQuantity', () => {
    it('should throw BadRequestException if quantity is negative or not integer', async () => {
      await expect(
        service.updateItemQuantity('user1', 'prod1', -1),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.updateItemQuantity('user1', 'prod1', 1.5),
      ).rejects.toThrow(BadRequestException);
    });

    it('should throw NotFoundException if product is not in cart', async () => {
      const cartWithSave = {
        userId: 'user1',
        items: [],
        total: 0,
        status: 'ACTIVE',
        save: jest.fn(),
      };

      mockCartModel.findOne.mockReturnValue(mockFindOnePopulate(cartWithSave));

      await expect(
        service.updateItemQuantity('user1', 'prod1', 2),
      ).rejects.toThrow(NotFoundException);
    });

    it('should decrease item quantity without removing the product and recalculate total', async () => {
      const cartWithSave = {
        userId: 'user1',
        items: [
          { productId: { toString: () => 'prod1' }, quantity: 4, price: 15000 },
        ],
        total: 60000,
        status: 'ACTIVE',
        save: jest.fn().mockResolvedValue(true),
      };

      mockCartModel.findOne.mockReturnValue(mockFindOnePopulate(cartWithSave));

      await service.updateItemQuantity('user1', 'prod1', 2);

      expect(cartWithSave.items).toHaveLength(1);
      expect(cartWithSave.items[0].quantity).toBe(2);
      expect(cartWithSave.total).toBe(30000);
      expect(cartWithSave.save).toHaveBeenCalled();
    });

    it('should remove item when quantity is set to 0', async () => {
      const cartWithSave = {
        userId: 'user1',
        items: [
          { productId: { toString: () => 'prod1' }, quantity: 2, price: 15000 },
        ],
        total: 30000,
        status: 'ACTIVE',
        save: jest.fn().mockResolvedValue(true),
      };

      mockCartModel.findOne.mockReturnValue(mockFindOnePopulate(cartWithSave));

      await service.updateItemQuantity('user1', 'prod1', 0);

      expect(cartWithSave.items).toHaveLength(0);
      expect(cartWithSave.total).toBe(0);
      expect(cartWithSave.save).toHaveBeenCalled();
    });

    it('should reject increasing quantity above available stock', async () => {
      const product = {
        _id: 'prod1',
        name: 'Ron Viejo',
        price: 55000,
        available: true,
        stock: 3,
      };
      const cartWithSave = {
        userId: 'user1',
        items: [
          { productId: { toString: () => 'prod1' }, quantity: 2, price: 55000 },
        ],
        total: 110000,
        status: 'ACTIVE',
        save: jest.fn(),
      };

      mockProductsService.findOne.mockResolvedValue(product);
      mockCartModel.findOne.mockReturnValue(mockFindOnePopulate(cartWithSave));

      await expect(
        service.updateItemQuantity('user1', 'prod1', 5),
      ).rejects.toThrow(BadRequestException);
      expect(cartWithSave.save).not.toHaveBeenCalled();
    });
  });

  describe('removeProduct', () => {
    it('should remove the product from cart items and recalculate total', async () => {
      const cartWithSave = {
        userId: 'user1',
        items: [
          { productId: { toString: () => 'prod1' }, quantity: 2, price: 10 },
        ],
        total: 20,
        status: 'ACTIVE',
        save: jest.fn().mockResolvedValue(true),
      };

      mockCartModel.findOne.mockReturnValue(mockFindOnePopulate(cartWithSave));

      await service.removeProduct('user1', 'prod1');

      expect(cartWithSave.items).toHaveLength(0);
      expect(cartWithSave.total).toBe(0);
      expect(cartWithSave.save).toHaveBeenCalled();
    });
  });

  describe('clearCart', () => {
    it('should empty all items and reset total to 0', async () => {
      const cartWithSave = {
        userId: 'user1',
        items: [
          { productId: 'prod1', quantity: 2, price: 10 },
          { productId: 'prod2', quantity: 1, price: 5 },
        ],
        total: 25,
        status: 'ACTIVE',
        save: jest.fn().mockResolvedValue(true),
      };

      mockCartModel.findOne.mockReturnValue(mockFindOnePopulate(cartWithSave));

      await service.clearCart('user1');

      expect(cartWithSave.items).toHaveLength(0);
      expect(cartWithSave.total).toBe(0);
      expect(cartWithSave.save).toHaveBeenCalled();
    });
  });
});
