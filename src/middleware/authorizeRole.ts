import type { NextFunction, Request, RequestHandler, Response } from 'express';

export type KonaRole = 'admin' | 'operator' | 'driver' | 'client' | 'guest';

export interface AuthorizeRoleOptions {
  allowedRoles: readonly KonaRole[];
  allowLegacyWithoutBearer?: boolean;
}

export function authorizeRole(options: AuthorizeRoleOptions): RequestHandler {
  const allowed = new Set(options.allowedRoles);

  return (
    request: Request,
    response: Response,
    next: NextFunction,
  ): void => {
    const authorization = request.header('authorization')?.trim();
    if (!authorization) {
      if (options.allowLegacyWithoutBearer) {
        next();
        return;
      }
      response.status(401).json({
        status: 'error',
        message: 'Authentication required.',
      });
      return;
    }

    if (!request.authIdentity) {
      response.status(401).json({
        status: 'error',
        message: 'Authentication required.',
      });
      return;
    }

    if (!allowed.has(request.authIdentity.role as KonaRole)) {
      response.status(403).json({
        status: 'error',
        message: 'Insufficient role.',
      });
      return;
    }

    next();
  };
}
