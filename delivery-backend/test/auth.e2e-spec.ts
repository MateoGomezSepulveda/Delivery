import { INestApplication } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import request from 'supertest';
import { TestAppFactory } from './helpers/test-app.factory';
import {
  EmailVerification,
  EmailVerificationDocument,
} from '../src/auth/schemas/email-verification.schema';

describe('Auth, Users Security & Mobile Pre-Prod (e2e)', () => {
  let app: INestApplication;
  let accessToken = '';

  beforeAll(async () => {
    app = await TestAppFactory.create();
  });

  afterAll(async () => {
    await app.close();
  });

  const testUser = {
    name: 'E2E Test User',
    email: 'e2e@delivery.com',
    password: 'Password123!',
    phone: '3001234567',
  };

  it('debe bloquear POST /api/v1/users sin autenticación (cerrado a solo ADMIN)', () => {
    return request(app.getHttpServer())
      .post('/api/v1/users')
      .send(testUser)
      .expect(401);
  });

  it('debe registrar un cliente vía POST /api/v1/auth/register con verificación obligatoria', () => {
    return request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send(testUser)
      .expect(201)
      .then((res) => {
        expect(res.body.success).toBe(true);
        expect(res.body.data.email).toBe(testUser.email);
        expect(res.body.data.requiresEmailVerification).toBe(true);
      });
  });

  it('debe verificar la cuenta con OTP y permitir iniciar sesión (POST /api/v1/auth/login)', async () => {
    const verificationModel = app.get<Model<EmailVerificationDocument>>(
      getModelToken(EmailVerification.name),
    );
    const doc = await verificationModel.findOne({ email: testUser.email });
    expect(doc?.code).toBeDefined();

    await request(app.getHttpServer())
      .post('/api/v1/auth/verify-email')
      .send({ email: testUser.email, code: doc!.code })
      .expect(200);

    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        email: testUser.email,
        password: testUser.password,
      })
      .expect(200);

    expect(loginRes.body.success).toBe(true);
    expect(loginRes.body.data.access_token).toBeDefined();
    expect(loginRes.body.data.refresh_token).toBeDefined();
    accessToken = loginRes.body.data.access_token;
  });

  it('debe registrar y eliminar tokens FCM del usuario autenticado', async () => {
    const fcmToken = 'e2e_fcm_device_token_1234567890';

    const addRes = await request(app.getHttpServer())
      .post('/api/v1/users/fcm-token')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ token: fcmToken })
      .expect(200);

    expect(addRes.body.data.fcmTokens).toContain(fcmToken);

    const removeRes = await request(app.getHttpServer())
      .delete('/api/v1/users/fcm-token')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ token: fcmToken })
      .expect(200);

    expect(removeRes.body.data.fcmTokens).not.toContain(fcmToken);
  });

  it('debe redirigir retornos móviles de MercadoPago a deliverypro:// bloqueando open redirects', async () => {
    const okRes = await request(app.getHttpServer())
      .get(
        '/api/v1/payments/success?platform=mobile&external_reference=ord-e2e',
      )
      .expect(302);
    expect(okRes.headers.location).toBe(
      'deliverypro://payments/success?external_reference=ord-e2e',
    );

    const evilRes = await request(app.getHttpServer())
      .get(
        '/api/v1/payments/failure?platform=mobile&returnUrl=https://evil.com/phish&external_reference=ord-e2e',
      )
      .expect(302);
    expect(evilRes.headers.location).toBe(
      'deliverypro://payments/failure?external_reference=ord-e2e',
    );
  });

  it('debe servir /.well-known/assetlinks.json como arreglo JSON sin envoltura y responder /health/ready', async () => {
    const assetLinksRes = await request(app.getHttpServer())
      .get('/.well-known/assetlinks.json')
      .expect(200);
    expect(Array.isArray(assetLinksRes.body)).toBe(true);

    const readyRes = await request(app.getHttpServer())
      .get('/api/v1/health/ready')
      .expect(200);
    expect(readyRes.body.data.status).toBe('ok');
  });

  it('debe permitir eliminar la cuenta propia (DELETE /api/v1/users/me) e impedir re-login', async () => {
    const delRes = await request(app.getHttpServer())
      .delete('/api/v1/users/me')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ password: testUser.password, reason: 'E2E test cleanup' })
      .expect(200);

    expect(delRes.body.data.deleted).toBe(true);

    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        email: testUser.email,
        password: testUser.password,
      })
      .expect(401);
  });
});
