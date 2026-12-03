import {
  normalizeClientError,
  normalizeHttpError,
} from '../../src/client/errors';
import {
  badRequestResponse,
  serverErrorResponse,
  unauthorizedResponse,
} from '../fixtures/apiResponses';

describe('FE-1 error normalization', () => {
  it('normalizes JSON 400 and 500 responses', async () => {
    const bad = await normalizeHttpError(badRequestResponse());
    expect(bad.error).toMatchObject({
      code: 'VALIDATION_ERROR',
      status: 400,
    });
    expect(bad.retryable).toBe(false);

    const server = await normalizeHttpError(serverErrorResponse());
    expect(server.error.status).toBe(500);
    expect(server.retryable).toBe(true);
  });

  it('normalizes 401, malformed JSON, timeout, and network failures', async () => {
    const unauthorized = await normalizeHttpError(unauthorizedResponse());
    expect(unauthorized.error.code).toBe('AUTHENTICATION_REQUIRED');

    const malformed = await normalizeHttpError({
      status: 502,
      json: async () => {
        throw new SyntaxError('Malformed JSON');
      },
      text: async () => 'not-json',
    });
    expect(malformed.error.code).toBe('NON_JSON_RESPONSE');

    expect(normalizeClientError(new Error('timeout')).error.status).toBe(0);
    expect(
      normalizeClientError({ name: 'AbortError' }).error,
    ).toMatchObject({ code: 'TIMEOUT', status: 408 });
    expect(
      normalizeClientError({ name: 'NetworkError' }).retryable,
    ).toBe(true);
  });
});
