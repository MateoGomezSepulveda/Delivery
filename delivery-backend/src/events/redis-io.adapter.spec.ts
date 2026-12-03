import { INestApplicationContext } from '@nestjs/common';
import { IoAdapter } from '@nestjs/platform-socket.io';
import { RedisIoAdapter } from './redis-io.adapter';

const mockConnect = jest.fn().mockResolvedValue(undefined);
const mockQuit = jest.fn().mockResolvedValue('OK');
const mockDuplicate = jest.fn(() => ({
  connect: mockConnect,
  quit: mockQuit,
}));

jest.mock('ioredis', () => {
  return jest.fn().mockImplementation(() => ({
    connect: mockConnect,
    quit: mockQuit,
    duplicate: mockDuplicate,
  }));
});

const mockAdapterInstance = jest.fn();
jest.mock('@socket.io/redis-adapter', () => ({
  createAdapter: jest.fn(() => mockAdapterInstance),
}));

describe('RedisIoAdapter', () => {
  const mockApp = {} as INestApplicationContext;

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('conecta pub/sub a Redis, aplica el adaptador al servidor IO y cierra conexiones limpiamente', async () => {
    const adapter = new RedisIoAdapter(mockApp);
    const mockServer = { adapter: jest.fn() };
    const superSpy = jest
      .spyOn(IoAdapter.prototype, 'createIOServer')
      .mockReturnValue(mockServer as any);

    await adapter.connectToRedis('redis://localhost:6379');
    expect(mockConnect).toHaveBeenCalledTimes(2);
    expect(mockDuplicate).toHaveBeenCalledTimes(1);

    const server = adapter.createIOServer(3000, { path: '/socket.io' } as any);
    expect(superSpy).toHaveBeenCalledWith(
      3000,
      expect.objectContaining({
        path: '/socket.io',
        cors: expect.objectContaining({
          credentials: true,
          origin: expect.any(Function),
        }),
      }),
    );
    expect(mockServer.adapter).toHaveBeenCalledWith(mockAdapterInstance);
    expect(server).toBe(mockServer);

    await adapter.close();
    expect(mockQuit).toHaveBeenCalledTimes(2);
    superSpy.mockRestore();
  });

  it('crea servidor IO sin adaptador Redis si aún no se llamó connectToRedis', () => {
    const adapter = new RedisIoAdapter(mockApp);
    const mockServer = { adapter: jest.fn() };
    const superSpy = jest
      .spyOn(IoAdapter.prototype, 'createIOServer')
      .mockReturnValue(mockServer as any);

    const server = adapter.createIOServer(0);
    expect(mockServer.adapter).not.toHaveBeenCalled();
    expect(server).toBe(mockServer);
    superSpy.mockRestore();
  });
});
