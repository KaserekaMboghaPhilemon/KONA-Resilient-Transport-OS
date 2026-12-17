import type { RequestHandler } from 'express';

const DEFAULT_DEVELOPMENT_ORIGINS = [
  'http://localhost:8081',
  'http://127.0.0.1:8081',
] as const;
const ALLOWED_METHODS = 'GET,POST,PUT,PATCH,DELETE,OPTIONS';
const ALLOWED_HEADERS =
  'Content-Type,Authorization,Idempotency-Key,X-Requested-With';

function getAllowedOrigins(): ReadonlySet<string> {
  const configuredOrigins = process.env.CORS_ALLOWED_ORIGINS;
  if (configuredOrigins !== undefined) {
    return new Set(
      configuredOrigins
        .split(',')
        .map((origin: string) => origin.trim())
        .filter((origin: string) => origin.length > 0),
    );
  }

  if (process.env.NODE_ENV !== 'production') {
    return new Set(DEFAULT_DEVELOPMENT_ORIGINS);
  }

  return new Set();
}

export function corsMiddleware(): RequestHandler {
  return (request, response, next) => {
    const origin = request.header('origin');
    const allowedOrigins = getAllowedOrigins();

    if (origin && allowedOrigins.has(origin)) {
      response.vary('Origin');
      response.setHeader('Access-Control-Allow-Origin', origin);
      response.setHeader('Access-Control-Allow-Methods', ALLOWED_METHODS);
      response.setHeader('Access-Control-Allow-Headers', ALLOWED_HEADERS);
    }

    if (request.method === 'OPTIONS') {
      response.sendStatus(204);
      return;
    }

    next();
  };
}
