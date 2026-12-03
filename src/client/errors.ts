export interface UiError {
  code: string;
  message: string;
  status: number;
}

export interface NormalizedError {
  error: UiError;
  retryable: boolean;
  originalError: unknown;
}

export interface HttpErrorResponseLike {
  status: number;
  statusText?: string;
  json?: () => Promise<unknown>;
  text?: () => Promise<string>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export async function normalizeHttpError(
  response: HttpErrorResponseLike,
  originalError?: unknown,
): Promise<NormalizedError> {
  let body: unknown;
  let malformedOrNonJson = false;
  try {
    if (typeof response.json === 'function') {
      try {
        body = await response.json();
      } catch {
        malformedOrNonJson = true;
        if (typeof response.text === 'function') {
          const text = await response.text();
          body = text ? safeJsonParse(text) : undefined;
          malformedOrNonJson = body === undefined;
        }
      }
    } else if (typeof response.text === 'function') {
      const text = await response.text();
      body = text ? safeJsonParse(text) : undefined;
      malformedOrNonJson = text.length > 0 && body === undefined;
    }
  } catch {
    body = undefined;
  }

  const record = isRecord(body) ? body : undefined;
  if (malformedOrNonJson) {
    return {
      error: {
        code: 'NON_JSON_RESPONSE',
        message: 'The server returned an unreadable response.',
        status: response.status || 502,
      },
      retryable: response.status >= 500 || response.status === 408 || response.status === 429,
      originalError: originalError ?? response,
    };
  }
  const code =
    typeof record?.code === 'string'
      ? record.code
      : response.status === 401
        ? 'AUTHENTICATION_REQUIRED'
        : response.status === 403
          ? 'FORBIDDEN'
          : response.status === 404
            ? 'NOT_FOUND'
            : response.status === 413
              ? 'PAYLOAD_TOO_LARGE'
              : 'HTTP_ERROR';
  const message =
    typeof record?.message === 'string'
      ? record.message
      : response.status >= 500
        ? 'An unexpected internal error occurred.'
        : 'The request could not be completed.';

  return {
    error: { code, message, status: response.status },
    retryable: response.status === 408 || response.status === 425 ||
      response.status === 429 || response.status >= 500,
    originalError: originalError ?? response,
  };
}

export function normalizeClientError(error: unknown): NormalizedError {
  if (isAbortError(error)) {
    return {
      error: { code: 'TIMEOUT', message: 'The request timed out.', status: 408 },
      retryable: true,
      originalError: error,
    };
  }
  if (isNetworkError(error)) {
    return {
      error: {
        code: 'NETWORK_ERROR',
        message: 'A network connection could not be established.',
        status: 0,
      },
      retryable: true,
      originalError: error,
    };
  }
  if (error instanceof SyntaxError) {
    return {
      error: {
        code: 'INVALID_JSON',
        message: 'The server returned malformed JSON.',
        status: 502,
      },
      retryable: false,
      originalError: error,
    };
  }
  return {
    error: {
      code: 'UNEXPECTED_ERROR',
      message: 'An unexpected error occurred.',
      status: 0,
    },
    retryable: false,
    originalError: error,
  };
}

function safeJsonParse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function isAbortError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const record = error as Record<string, unknown>;
  return record.name === 'AbortError' || record.name === 'TimeoutError';
}

function isNetworkError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const record = error as Record<string, unknown>;
  return record.name === 'NetworkError' ||
    record.name === 'TypeError' ||
    record instanceof TypeError;
}
