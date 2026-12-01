import express from 'express';
import request from 'supertest';
import {
  globalErrorHandler,
  HttpValidationError,
  notFoundHandler,
  requireE164Phone,
  requireEnum,
  requireNonEmptyString,
  requireUuid,
} from '../errorHandler';

function createApp(jsonLimit = '32kb'): express.Express {
  const app = express();
  app.use(express.json({ limit: jsonLimit }));
  app.post('/echo', (req, res) => res.json(req.body));
  app.get('/failure', (_req, _res, next) => {
    next(new Error('database password should not be exposed'));
  });
  app.get('/invalid', (_req, _res, next) => {
    next(new HttpValidationError(422, 'INVALID_FIELD', 'Field is invalid.', { field: 'name' }));
  });
  app.use(notFoundHandler);
  app.use(globalErrorHandler);
  return app;
}

describe('errorHandler middleware', () => {
  it('returns a sanitized error for malformed JSON', async () => {
    const response = await request(createApp())
      .post('/echo')
      .set('Content-Type', 'application/json')
      .send('{"broken":');

    expect(response.status).toBe(400);
    expect(response.body).toEqual({
      status: 'error',
      code: 'INVALID_JSON',
      message: 'Malformed JSON request body.',
    });
  });

  it('returns a sanitized error for oversized JSON payloads', async () => {
    const response = await request(createApp('10b'))
      .post('/echo')
      .send({ payload: 'this exceeds the limit' });

    expect(response.status).toBe(413);
    expect(response.body).toEqual({
      status: 'error',
      code: 'PAYLOAD_TOO_LARGE',
      message: 'Request payload exceeds size limit.',
    });
  });

  it('returns the standard response for unknown routes', async () => {
    const response = await request(createApp()).get('/missing');

    expect(response.status).toBe(404);
    expect(response.body).toEqual({
      status: 'error',
      code: 'NOT_FOUND',
      message: 'Route not found.',
    });
  });

  it('maps HttpValidationError to its status, code, message, and details', async () => {
    const response = await request(createApp()).get('/invalid');

    expect(response.status).toBe(422);
    expect(response.body).toEqual({
      status: 'error',
      code: 'INVALID_FIELD',
      message: 'Field is invalid.',
      details: { field: 'name' },
    });
  });

  it('validates UUID, E.164 phone, non-empty string, and enum values', () => {
    expect(requireUuid('550e8400-e29b-41d4-a716-446655440000', 'id')).toBe(
      '550e8400-e29b-41d4-a716-446655440000',
    );
    expect(requireE164Phone('+254700000001', 'phone')).toBe('+254700000001');
    expect(requireNonEmptyString('  KONA  ', 'name')).toBe('KONA');
    expect(requireEnum('driver', 'role', ['driver', 'operator'] as const)).toBe(
      'driver',
    );

    expect(() => requireUuid('not-a-uuid', 'id')).toThrow(HttpValidationError);
    expect(() => requireE164Phone('0700000001', 'phone')).toThrow(
      HttpValidationError,
    );
    expect(() => requireNonEmptyString('  ', 'name')).toThrow(
      HttpValidationError,
    );
    expect(() =>
      requireEnum('admin', 'role', ['driver', 'operator'] as const),
    ).toThrow(HttpValidationError);
  });

  it('returns a sanitized 500 response and logs the unexpected error', async () => {
    const logError = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const response = await request(createApp()).get('/failure');

      expect(response.status).toBe(500);
      expect(response.body).toEqual({
        status: 'error',
        code: 'INTERNAL_ERROR',
        message: 'An unexpected internal error occurred.',
      });
      expect(JSON.stringify(response.body)).not.toContain('database password');
      expect(logError).toHaveBeenCalled();
    } finally {
      logError.mockRestore();
    }
  });
});
