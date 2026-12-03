import { MongoMemoryServer } from 'mongodb-memory-server';

export default async function () {
  // Encendemos la base de datos temporal con timeout holgado para Windows/CI
  const mongoServer = await MongoMemoryServer.create({
    instance: {
      launchTimeout: 30000,
    },
  });
  const uri = mongoServer.getUri();

  // Guardamos la instancia globalmente para poder apagarla después
  (global as any).__MONGOINSTANCE = mongoServer;

  // Engañamos a NestJS para que use esta DB y entorno test
  process.env.NODE_ENV = 'test';
  process.env.MONGO_URI = uri;
  if (!process.env.JWT_SECRET) {
    process.env.JWT_SECRET = 'super-secret-e2e-test-key-32-chars!!';
  }
}
