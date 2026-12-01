import type { NextFunction, Request, RequestHandler, Response } from 'express';
import {
  AuthSessionError,
  AuthSessionService,
  type AuthIdentity,
  type AuthSessionStore,
  type RevocationCache,
} from '../services/AuthSessionService';

const BEARER_ROLES = new Set(['guest', 'client', 'driver', 'admin', 'operator']);

declare global {
  namespace Express {
    interface Request {
      authIdentity?: AuthIdentity;
    }
  }
}

export interface AuthenticateBearerOptions {
  authSessionService?: AuthSessionService;
  accessSecret?: string;
  store?: AuthSessionStore;
  revocationCache?: RevocationCache | null;
  clock?: () => Date;
}

function splitBearerHeader(request: Request): string | null {
  const header = request.header('authorization');
  if (!header) {
    return null;
  }
  const match = /^Bearer[ \t]+([^ \t]+)$/i.exec(header.trim());
  return match?.[1] ?? null;
}

export function authenticateBearer(
  options: AuthenticateBearerOptions = {},
): RequestHandler {
  let service = options.authSessionService;

  return async (
    request: Request,
    response: Response,
    next: NextFunction,
  ): Promise<void> => {
    const token = splitBearerHeader(request);
    if (!token) {
      const header = request.header('authorization');
      if (header?.trim()) {
        response.status(401).json({
          status: 'error',
          message: 'Invalid Authorization header.',
        });
        return;
      }
      next();
      return;
    }

    try {
      if (!service) {
        service = new AuthSessionService({
          accessSecret: options.accessSecret,
          store: options.store,
          revocationCache: options.revocationCache,
          clock: options.clock,
        });
      }
      const identity = await service.verifyAccessToken(token);
      if (!BEARER_ROLES.has(identity.role)) {
        response.status(401).json({
          status: 'error',
          message: 'Access token is invalid or revoked.',
        });
        return;
      }
      request.authIdentity = identity;
      response.locals.authIdentity = identity;
      next();
    } catch (error) {
      if (error instanceof AuthSessionError) {
        response.status(401).json({
          status: 'error',
          message:
            error.code === 'EXPIRED_TOKEN'
              ? 'Access token has expired.'
              : 'Access token is invalid or revoked.',
        });
        return;
      }
      response.status(401).json({
        status: 'error',
        message: 'Access token authentication failed.',
      });
    }
  };
}
