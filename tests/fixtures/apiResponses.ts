export const okResponse = (body: unknown = { status: 'ok' }) => ({
  ok: true,
  status: 200,
  statusText: 'OK',
  json: async () => body,
  text: async () => JSON.stringify(body),
});

export const badRequestResponse = (body: unknown = {
  status: 'error',
  code: 'VALIDATION_ERROR',
  message: 'Invalid request.',
}) => ({
  ok: false,
  status: 400,
  statusText: 'Bad Request',
  json: async () => body,
  text: async () => JSON.stringify(body),
});

export const serverErrorResponse = () => ({
  ok: false,
  status: 500,
  statusText: 'Internal Server Error',
  json: async () => ({
    status: 'error',
    code: 'INTERNAL_ERROR',
    message: 'An unexpected internal error occurred.',
  }),
  text: async () =>
    JSON.stringify({
      status: 'error',
      code: 'INTERNAL_ERROR',
      message: 'An unexpected internal error occurred.',
    }),
});

export const unauthorizedResponse = () => ({
  ok: false,
  status: 401,
  statusText: 'Unauthorized',
  json: async () => ({
    status: 'error',
    code: 'AUTHENTICATION_REQUIRED',
    message: 'Authentication required.',
  }),
  text: async () =>
    JSON.stringify({
      status: 'error',
      code: 'AUTHENTICATION_REQUIRED',
      message: 'Authentication required.',
    }),
});
