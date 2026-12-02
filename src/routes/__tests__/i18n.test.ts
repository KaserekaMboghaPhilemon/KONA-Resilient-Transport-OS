import express from 'express';
import request from 'supertest';
import {
  globalErrorHandler,
  notFoundHandler,
} from '../../middleware/errorHandler';
import {
  DynamicTranslationService,
  InMemoryTranslationCacheStore,
} from '../../services/DynamicTranslationService';
import { createI18nRouter } from '../i18n';

jest.mock('../../database/knex', () => ({ knex: {} }));

const CLIENT_ID = '123e4567-e89b-42d3-a456-426614174000';
const GUEST_ID = '123e4567-e89b-42d3-a456-426614174001';

function createApp(service: DynamicTranslationService) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const authorization = req.header('authorization');
    if (authorization === 'Bearer client') {
      req.authIdentity = {
        userId: CLIENT_ID,
        role: 'client',
        deviceId: 'test-device',
        familyId: 'test-family',
        jti: 'test-jti',
      };
    } else if (authorization === 'Bearer guest') {
      req.authIdentity = {
        userId: GUEST_ID,
        role: 'guest',
        deviceId: 'test-device',
        familyId: 'test-family',
        jti: 'test-jti',
      };
    }
    next();
  });
  app.use('/api/v1/i18n', createI18nRouter({ service }));
  app.use(notFoundHandler);
  app.use(globalErrorHandler);
  return app;
}

describe('i18n routes', () => {
  it('lists languages and serves locale bundles with cache headers', async () => {
    const service = new DynamicTranslationService({
      store: new InMemoryTranslationCacheStore(),
    });
    const app = createApp(service);

    const languages = await request(app).get('/api/v1/i18n/languages');
    expect(languages.status).toBe(200);
    expect(languages.body.languages.map((language: { code: string }) => language.code)).toEqual(
      expect.arrayContaining(['en', 'sw', 'fr', 'ln', 'lg', 'tuv', 'ki', 'luo', 'luy', 'kln', 'so', 'rw', 'rn', 'nnb']),
    );
    expect(languages.body.total).toBeGreaterThan(50);

    const kenya = await request(app)
      .get('/api/v1/i18n/languages')
      .query({ country: 'KE' });
    expect(kenya.status).toBe(200);
    expect(kenya.body.languages.map((language: { code: string }) => language.code)).toEqual(
      expect.arrayContaining(['tuv', 'ki', 'luo', 'luy', 'kln', 'so', 'sw', 'en']),
    );
    const sudan = await request(app)
      .get('/api/v1/i18n/languages')
      .query({ country: 'SD' });
    const southSudan = await request(app)
      .get('/api/v1/i18n/languages')
      .query({ country: 'SS' });
    expect(sudan.body.languages.map((language: { code: string }) => language.code)).toEqual(
      expect.arrayContaining(['ar', 'en', 'apd']),
    );
    expect(southSudan.body.languages.map((language: { code: string }) => language.code)).toEqual(
      expect.arrayContaining(['en', 'pga', 'din', 'nus']),
    );
    const sudanArabic = sudan.body.languages.find(
      (language: { code: string }) => language.code === 'apd',
    );
    const southSudanDinka = southSudan.body.languages.find(
      (language: { code: string }) => language.code === 'din',
    );
    expect(sudanArabic.countries).toEqual(
      expect.arrayContaining([{ iso2: 'SD', name: 'Sudan', flag: '🇸🇩' }]),
    );
    expect(southSudanDinka.countries).toEqual(
      expect.arrayContaining([{ iso2: 'SS', name: 'South Sudan', flag: '🇸🇸' }]),
    );
    for (const [searchTerm, expectedCode] of [
      ['Dinka', 'din'],
      ['Thuɔŋjäŋ', 'din'],
      ['Nuer', 'nus'],
      ['Juba Arabic', 'pga'],
      ['Sudanese Arabic', 'apd'],
    ]) {
      const search = await request(app)
        .get('/api/v1/i18n/languages')
        .query({ q: searchTerm });
      expect(search.status).toBe(200);
      expect(search.body.total).toBeGreaterThan(0);
      expect(search.body.languages.map((language: { code: string }) => language.code)).toContain(expectedCode);
    }
    for (const alias of ['Kinande', 'Yira', 'Lukonzo']) {
      const search = await request(app)
        .get('/api/v1/i18n/languages')
        .query({ q: alias });
      expect(search.status).toBe(200);
      expect(search.body.languages.map((language: { code: string }) => language.code)).toContain('nnb');
    }
    const gikuyu = await request(app)
      .get('/api/v1/i18n/languages')
      .query({ q: 'Gĩkũyũ' });
    expect(gikuyu.body.languages.map((language: { code: string }) => language.code)).toContain('ki');

    const bundle = await request(app)
      .get('/api/v1/i18n/bundle')
      .query({ locale: 'sw-KE' });
    expect(bundle.status).toBe(200);
    expect(bundle.body).toMatchObject({
      status: 'ok',
      locale: 'sw',
      version: '1.0.0',
    });
    expect(bundle.body.strings.passenger).toBe('Abiria');
    expect(bundle.headers.etag).toBeTruthy();
    expect(bundle.headers['cache-control']).toContain('public');
  });

  it('translates single and batch content and returns cache hits', async () => {
    const translator = jest.fn().mockResolvedValue({
      translatedText: 'Bonjour',
      provider: 'route-provider',
    });
    const service = new DynamicTranslationService({
      store: new InMemoryTranslationCacheStore(),
      translator,
    });
    const app = createApp(service);

    const single = await request(app)
      .post('/api/v1/i18n/translate')
      .set('Authorization', 'Bearer guest')
      .send({ text: 'Hello', source_locale: 'en', target_locale: 'fr' });
    const replay = await request(app)
      .post('/api/v1/i18n/translate')
      .set('Authorization', 'Bearer guest')
      .send({ text: 'Hello', source_locale: 'en-US', target_locale: 'fr-CD' });
    expect(single.status).toBe(200);
    expect(single.body.results[0]).toMatchObject({
      translated_text: 'Bonjour',
      cached: false,
    });
    expect(replay.body.results[0].cached).toBe(true);

    const batch = await request(app)
      .post('/api/v1/i18n/translate')
      .set('Authorization', 'Bearer client')
      .send({
        items: [
          { id: 'first', text: 'Trip' },
          { id: 'second', text: 'Account' },
        ],
        source_locale: 'en',
        target_locale: 'sw',
      });
    expect(batch.status).toBe(200);
    expect(batch.body.results).toHaveLength(2);
    expect(batch.body.results[0].id).toBe('first');
  });

  it('returns 400 validation errors for invalid batch and locale input', async () => {
    const service = new DynamicTranslationService({
      store: new InMemoryTranslationCacheStore(),
    });
    const app = createApp(service);

    const missingText = await request(app)
      .post('/api/v1/i18n/translate')
      .set('Authorization', 'Bearer client')
      .send({ text: '  ', target_locale: 'sw' });
    const unsupportedLocale = await request(app)
      .post('/api/v1/i18n/translate')
      .set('Authorization', 'Bearer client')
      .send({ text: 'Hello', target_locale: 'xx' });
    const oversizedBatch = await request(app)
      .post('/api/v1/i18n/translate')
      .set('Authorization', 'Bearer guest')
      .send({
        items: Array.from({ length: 51 }, (_, index) => ({ text: `Text ${index}` })),
        target_locale: 'en',
      });
    const unauthenticated = await request(app)
      .post('/api/v1/i18n/translate')
      .send({ text: 'Hello', target_locale: 'sw' });

    expect(missingText.status).toBe(400);
    expect(unsupportedLocale.status).toBe(400);
    expect(oversizedBatch.status).toBe(400);
    expect(unauthenticated.status).toBe(401);
  });
});
