import { Test, TestingModule } from '@nestjs/testing';
import { ProductsService } from './products.service';
import { getModelToken } from '@nestjs/mongoose';
import { Product } from './schemas/product.schema';
import { Order } from 'src/orders/schemas/order.schema';
import { CategoriesService } from 'src/categories/categories.service';
import { UploadsService } from 'src/uploads/uploads.service';
import { BadRequestException, NotFoundException } from '@nestjs/common';

describe('ProductsService', () => {
  let service: ProductsService;
  let categoriesService: CategoriesService;

  const mockSave = jest.fn();

  const mockProductModel = jest.fn().mockImplementation(() => ({
    save: mockSave,
  })) as any;

  mockProductModel.findById = jest.fn();
  mockProductModel.findByIdAndUpdate = jest.fn();
  mockProductModel.findByIdAndDelete = jest.fn();
  mockProductModel.findOneAndUpdate = jest.fn();
  mockProductModel.updateOne = jest.fn();
  mockProductModel.updateMany = jest.fn();
  mockProductModel.find = jest.fn();
  mockProductModel.countDocuments = jest.fn();

  const mockOrderModel = {
    findOne: jest.fn(),
  };

  const mockCategoriesService = {
    findOne: jest.fn(),
  };

  const mockUploadsService = {
    deleteFile: jest.fn().mockResolvedValue(true),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ProductsService,
        { provide: getModelToken(Product.name), useValue: mockProductModel },
        { provide: getModelToken(Order.name), useValue: mockOrderModel },
        { provide: CategoriesService, useValue: mockCategoriesService },
        { provide: UploadsService, useValue: mockUploadsService },
      ],
    }).compile();

    service = module.get<ProductsService>(ProductsService);
    categoriesService = module.get<CategoriesService>(CategoriesService);
    jest.clearAllMocks();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('create', () => {
    it('should throw NotFoundException if category does not exist', async () => {
      mockCategoriesService.findOne.mockResolvedValue(null);

      // Intentamos crear con un categoryId inválido
      await expect(
        service.create({
          name: 'Pizza',
          description: 'Deliciosa',
          price: 15,
          categoryId: 'badId',
        }),
      ).rejects.toThrow(NotFoundException);
    });

    it('debe crear y retornar el producto si la categoria existe', async () => {
      const categoriaFalsa = { _id: 'cat-1', name: 'Pizzas' };
      const productoEsperado = { _id: 'prod-1', name: 'Margarita' };

      mockCategoriesService.findOne.mockResolvedValue(categoriaFalsa);
      mockSave.mockResolvedValue(productoEsperado);

      const result = await service.create({
        name: 'Margarita',
        categoryId: 'cat-1',
      } as any);

      expect(mockCategoriesService.findOne).toHaveBeenCalledWith('cat-1');
      expect(mockSave).toHaveBeenCalled();
      expect(result).toEqual(productoEsperado);
    });
  });

  describe('remove', () => {
    it('should throw BadRequestException if product is in an order', async () => {
      // Simulamos que el producto sí existe
      mockProductModel.findById.mockResolvedValue({ _id: 'prodId' });
      // Simulamos que sí encontró una orden usándolo
      mockOrderModel.findOne.mockResolvedValue({ _id: 'order1' });

      await expect(service.remove('prodId')).rejects.toThrow(
        BadRequestException,
      );
    });

    it('should throw NotFoundException if product is not found on delete', async () => {
      // Simulamos que el producto NO existe
      mockProductModel.findById.mockResolvedValue(null);

      await expect(service.remove('nonExistentId')).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('findOne', () => {
    it('debe retornar el producto si existe', async () => {
      const productoFalso = { _id: '123', name: 'Pizza' };
      mockProductModel.findById.mockReturnValue({
        populate: jest.fn().mockResolvedValue(productoFalso),
      });

      const resultado = await service.findOne('123');

      expect(mockProductModel.findById).toHaveBeenCalledWith('123');
      expect(resultado).toEqual(productoFalso);
    });

    it('debe lanzar NotFoundException si elproducto no existe', async () => {
      mockProductModel.findById.mockReturnValue({
        populate: jest.fn().mockResolvedValue(null),
      });

      await expect(service.findOne('123')).rejects.toThrow(NotFoundException);
    });
  });

  describe('update', () => {
    it('debe actualizar y retornar el producto modificado', async () => {
      const productoActualizado = { _id: '123', name: 'Pizza Actualizada' };
      mockProductModel.findById.mockResolvedValue({ _id: '123' });
      mockProductModel.findByIdAndUpdate.mockResolvedValue(productoActualizado);

      const resultado = await service.update('123', {
        name: 'Pizza Actualizada',
      } as any);

      expect(mockProductModel.findByIdAndUpdate).toHaveBeenCalledWith(
        '123',
        { name: 'Pizza Actualizada' } as any,
        { new: true },
      );
      expect(resultado).toEqual(productoActualizado);
    });

    it('debe lanzar NotFoundException si el producto no existe al actualizar', async () => {
      mockProductModel.findById.mockResolvedValue(null);

      await expect(
        service.update('123', { name: 'Pizza Actualizada' } as any),
      ).rejects.toThrow(NotFoundException);
    });

    it('marca available=false automáticamente al actualizar stock a 0', async () => {
      mockProductModel.findById.mockResolvedValue({
        _id: '123',
        stock: 5,
        available: true,
      });
      mockProductModel.findByIdAndUpdate.mockResolvedValue({
        _id: '123',
        stock: 0,
        available: false,
      });

      const res = await service.update('123', { stock: 0 });

      expect(mockProductModel.findByIdAndUpdate).toHaveBeenCalledWith(
        '123',
        expect.objectContaining({ stock: 0, available: false }),
        { new: true },
      );
      expect(res?.available).toBe(false);
    });

    it('rechaza activar available=true cuando el stock es 0', async () => {
      mockProductModel.findById.mockResolvedValue({
        _id: '123',
        stock: 0,
        available: false,
      });

      await expect(service.update('123', { available: true })).rejects.toThrow(
        BadRequestException,
      );
    });

    it('elimina en S3 la imagen anterior al reemplazarla en update()', async () => {
      const oldImage =
        'https://bucket.s3.us-east-1.amazonaws.com/products/old.jpg';
      const newImage =
        'https://bucket.s3.us-east-1.amazonaws.com/products/new.jpg';

      mockProductModel.findById.mockResolvedValue({
        _id: '123',
        image: oldImage,
        stock: 5,
        available: true,
      });
      mockProductModel.findByIdAndUpdate.mockResolvedValue({
        _id: '123',
        image: newImage,
      });

      await service.update('123', { image: newImage });

      expect(mockUploadsService.deleteFile).toHaveBeenCalledWith(oldImage);
    });
  });

  describe('reserveStockForOrder & restoreStockForOrder', () => {
    it('descuenta stock atómicamente y marca available=false cuando llega a 0', async () => {
      mockProductModel.findOneAndUpdate.mockResolvedValueOnce({
        _id: 'prod-1',
        costPrice: 12000,
        stock: 0,
        available: true,
      });
      mockProductModel.updateOne.mockResolvedValueOnce({});

      const snapshots = await service.reserveStockForOrder([
        { productId: 'prod-1', quantity: 2, name: 'Whisky' },
      ]);

      expect(mockProductModel.findOneAndUpdate).toHaveBeenCalledWith(
        { _id: 'prod-1', available: true, stock: { $gte: 2 } },
        { $inc: { stock: -2 } },
        { new: true },
      );
      expect(mockProductModel.updateOne).toHaveBeenCalledWith(
        { _id: 'prod-1', stock: { $lte: 0 } },
        { $set: { available: false, stock: 0 } },
      );
      expect(snapshots.get('prod-1')).toEqual({
        productId: 'prod-1',
        costPrice: 12000,
        remainingStock: 0,
      });
    });

    it('hace rollback si un segundo producto no tiene stock suficiente', async () => {
      mockProductModel.findOneAndUpdate
        .mockResolvedValueOnce({
          _id: 'prod-1',
          costPrice: 10000,
          stock: 3,
          available: true,
        })
        .mockResolvedValueOnce(null);
      mockProductModel.findById.mockResolvedValueOnce({
        _id: 'prod-2',
        name: 'Vino Reserva',
        stock: 1,
        available: true,
      });
      mockProductModel.findByIdAndUpdate.mockResolvedValueOnce({
        _id: 'prod-1',
        stock: 5,
        available: true,
      });

      await expect(
        service.reserveStockForOrder([
          { productId: 'prod-1', quantity: 2, name: 'Queso' },
          { productId: 'prod-2', quantity: 4, name: 'Vino Reserva' },
        ]),
      ).rejects.toThrow(BadRequestException);

      expect(mockProductModel.findByIdAndUpdate).toHaveBeenCalledWith(
        'prod-1',
        { $inc: { stock: 2 } },
        { new: true },
      );
    });

    it('findAll aplica filtros de texto, categoría, disponibilidad, rango de precios y ordenamiento', async () => {
      const chain = {
        sort: jest.fn().mockReturnThis(),
        skip: jest.fn().mockReturnThis(),
        limit: jest.fn().mockReturnThis(),
        populate: jest.fn().mockResolvedValue([{ _id: 'p1', name: 'Ron' }]),
      };
      mockProductModel.find.mockReturnValueOnce(chain);
      mockProductModel.countDocuments.mockResolvedValueOnce(1);

      const res = await service.findAll({
        page: 2,
        limit: 5,
        search: 'ron',
        categoryId: 'cat-1',
        available: true,
        minPrice: 10000,
        maxPrice: 90000,
        sortBy: 'price',
        sortOrder: 'asc',
      });

      expect(mockProductModel.find).toHaveBeenCalledWith({
        $text: { $search: 'ron' },
        categoryId: 'cat-1',
        available: true,
        price: { $gte: 10000, $lte: 90000 },
      });
      expect(chain.sort).toHaveBeenCalledWith({ price: 1 });
      expect(res.meta).toEqual({ total: 1, page: 2, lastPage: 1 });
    });

    it('reactiva available=true al reponer stock desde 0, normaliza costPrice/lowStockThreshold y elimina producto libre con su imagen S3', async () => {
      mockProductModel.findById.mockResolvedValueOnce({
        _id: 'p1',
        stock: 0,
        available: false,
      });
      mockProductModel.findByIdAndUpdate.mockResolvedValueOnce({
        _id: 'p1',
        stock: 8,
        available: true,
        costPrice: 5000,
        lowStockThreshold: 3,
      });

      const updated = await service.update('p1', {
        stock: 8,
        costPrice: 5000,
        lowStockThreshold: 3,
      });
      expect(updated?.available).toBe(true);

      // remove exitoso
      mockProductModel.findById.mockResolvedValueOnce({
        _id: 'p1',
        image: 'https://bucket.s3.amazonaws.com/products/p1.jpg',
      });
      mockOrderModel.findOne.mockResolvedValueOnce(null);
      mockProductModel.findByIdAndDelete.mockResolvedValueOnce({ _id: 'p1' });

      await service.remove('p1');
      expect(mockUploadsService.deleteFile).toHaveBeenCalledWith(
        'https://bucket.s3.amazonaws.com/products/p1.jpg',
      );

      // findByCategory y restoreStockForOrder reactivando producto agotado
      mockProductModel.find.mockResolvedValueOnce([{ _id: 'p1' }]);
      expect(await service.findByCategory('cat-1')).toEqual([{ _id: 'p1' }]);

      mockProductModel.findByIdAndUpdate.mockResolvedValueOnce({
        _id: 'p1',
        stock: 3,
        available: false,
      });
      mockProductModel.updateOne.mockResolvedValueOnce({});
      await service.restoreStockForOrder([{ productId: 'p1', quantity: 3 }]);
      expect(mockProductModel.updateOne).toHaveBeenCalledWith(
        { _id: 'p1' },
        { $set: { available: true } },
      );
    });

    it('lanza error claro cuando un producto no existe o está agotado durante reserveStockForOrder', async () => {
      mockProductModel.findOneAndUpdate.mockResolvedValueOnce(null);
      mockProductModel.findById.mockResolvedValueOnce(null);
      await expect(
        service.reserveStockForOrder([{ productId: 'gone', quantity: 1 }]),
      ).rejects.toThrow(BadRequestException);

      mockProductModel.findOneAndUpdate.mockResolvedValueOnce(null);
      mockProductModel.findById.mockResolvedValueOnce({
        _id: 'soldout',
        name: 'Aguardiente',
        stock: 0,
        available: false,
      });
      await expect(
        service.reserveStockForOrder([{ productId: 'soldout', quantity: 1 }]),
      ).rejects.toThrow(BadRequestException);
    });
  });
});
