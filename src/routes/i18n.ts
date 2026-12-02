import { createHash } from 'node:crypto';
import { Router, type Request } from 'express';
import { authorizeRole } from '../middleware/authorizeRole';
import {
  HttpValidationError,
  requireNonEmptyString,
} from '../middleware/errorHandler';
import { DynamicTranslationService } from '../services/DynamicTranslationService';

const ROLES = ['client', 'driver', 'guest', 'admin', 'operator'] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requestBody(request: Request): Record<string, unknown> {
  if (!isRecord(request.body)) {
    throw new HttpValidationError(400, 'VALIDATION_ERROR', 'A JSON request body is required.', {
      field: 'body',
    });
  }
  return request.body;
}

export interface I18nRouterOptions {
  service?: Pick<
    DynamicTranslationService,
    'getUiBundle' | 'listSupportedLanguages' | 'translateText' | 'translateBatch'
  >;
}

export function createI18nRouter(options: I18nRouterOptions = {}): ReturnType<typeof Router> {
  const router = Router();
  const service = options.service ?? new DynamicTranslationService();

  router.get('/languages', (request, response) => {
    const q =
      request.query.q === undefined
        ? undefined
        : requireNonEmptyString(request.query.q, 'q');
    const country =
      request.query.country === undefined
        ? undefined
        : requireNonEmptyString(request.query.country, 'country');
    const category =
      request.query.category === undefined
        ? undefined
        : requireNonEmptyString(request.query.category, 'category');
    if (
      category !== undefined &&
      category !== 'regional_indigenous' &&
      category !== 'national_official'
    ) {
      throw new HttpValidationError(
        400,
        'VALIDATION_ERROR',
        'category must be regional_indigenous or national_official.',
        { field: 'category' },
      );
    }
    const languages = service.listSupportedLanguages({
      ...(q !== undefined ? { q } : {}),
      ...(country !== undefined ? { country } : {}),
      ...(category !== undefined
        ? { category: category as 'regional_indigenous' | 'national_official' }
        : {}),
    });
    response.status(200).json({
      status: 'ok',
      total: languages.length,
      languages,
    });
  });

  router.get('/bundle', (request, response) => {
    const locale =
      request.query.locale === undefined
        ? undefined
        : requireNonEmptyString(request.query.locale, 'locale');
    const bundle = service.getUiBundle(locale);
    const etag = `"${createHash('sha256')
      .update(`${bundle.version}:${bundle.locale}:${JSON.stringify(bundle.strings)}`)
      .digest('hex')
      .slice(0, 16)}"`;
    response.setHeader('ETag', etag);
    response.setHeader('Cache-Control', 'public, max-age=300');
    response.status(200).json({ status: 'ok', ...bundle });
  });

  router.post(
    '/translate',
    authorizeRole({ allowedRoles: ROLES }),
    async (request, response) => {
      const body = requestBody(request);
      const targetLocale = requireNonEmptyString(body.target_locale, 'target_locale');
      const sourceLocale =
        body.source_locale === undefined
          ? undefined
          : requireNonEmptyString(body.source_locale, 'source_locale');

      if (body.items !== undefined) {
        if (!Array.isArray(body.items)) {
          throw new HttpValidationError(
            400,
            'VALIDATION_ERROR',
            'items must be an array.',
            { field: 'items' },
          );
        }
        const results = await service.translateBatch({
          items: body.items as Array<{ id?: string; text: string }>,
          target_locale: targetLocale,
          ...(sourceLocale !== undefined ? { source_locale: sourceLocale } : {}),
        });
        response.status(200).json({ status: 'ok', results });
        return;
      }

      const text = requireNonEmptyString(body.text, 'text');
      const result = await service.translateText({
        text,
        target_locale: targetLocale,
        ...(sourceLocale !== undefined ? { source_locale: sourceLocale } : {}),
      });
      response.status(200).json({ status: 'ok', results: [result] });
    },
  );

  return router;
}

const i18nRouter = createI18nRouter();
export default i18nRouter;
