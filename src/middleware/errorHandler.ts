import type {
  ErrorRequestHandler,
  RequestHandler,
} from 'express';

export class HttpValidationError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'HttpValidationError';
  }
}

export function requireUuid(val: unknown, field: string): string {
  if (
    typeof val !== 'string' ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(val)
  ) {
    throw new HttpValidationError(
      400,
      'VALIDATION_ERROR',
      `${field} must be a valid UUID.`,
      { field },
    );
  }
  return val;
}

export function requireE164Phone(val: unknown, field: string): string {
  if (typeof val !== 'string' || !/^\+[1-9]\d{1,14}$/.test(val)) {
    throw new HttpValidationError(
      400,
      'VALIDATION_ERROR',
      `${field} must be a valid E.164 phone number.`,
      { field },
    );
  }
  return val;
}

export function requireNonEmptyString(val: unknown, field: string): string {
  if (typeof val !== 'string' || val.trim().length === 0) {
    throw new HttpValidationError(
      400,
      'VALIDATION_ERROR',
      `${field} must be a non-empty string.`,
      { field },
    );
  }
  return val.trim();
}

export function requireEnum<const T extends readonly (string | number)[]>(
  val: unknown,
  field: string,
  allowed: T,
): T[number] {
  const match = allowed.find((candidate) => candidate === val);
  if (match === undefined) {
    throw new HttpValidationError(
      400,
      'VALIDATION_ERROR',
      `${field} must be one of: ${allowed.join(', ')}.`,
      { field },
    );
  }
  return match;
}

export const notFoundHandler: RequestHandler = (_req, res) => {
  res.status(404).json({
    status: 'error',
    code: 'NOT_FOUND',
    message: 'Route not found.',
  });
};

export const globalErrorHandler: ErrorRequestHandler = (
  err: unknown,
  _req,
  res,
  _next,
) => {
  const error = err as { type?: unknown; status?: unknown };
  if (error?.type === 'entity.too.large' || error?.status === 413) {
    res.status(413).json({
      status: 'error',
      code: 'PAYLOAD_TOO_LARGE',
      message: 'Request payload exceeds size limit.',
    });
    return;
  }

  if (
    error?.type === 'entity.parse.failed' ||
    (err instanceof SyntaxError && error.status === 400)
  ) {
    res.status(400).json({
      status: 'error',
      code: 'INVALID_JSON',
      message: 'Malformed JSON request body.',
    });
    return;
  }

  if (err instanceof HttpValidationError) {
    res.status(err.status).json({
      status: 'error',
      code: err.code,
      message: err.message,
      ...(err.details ? { details: err.details } : {}),
    });
    return;
  }

  console.error('[globalErrorHandler] Unexpected request error:', err);
  res.status(500).json({
    status: 'error',
    code: 'INTERNAL_ERROR',
    message: 'An unexpected internal error occurred.',
  });
};
