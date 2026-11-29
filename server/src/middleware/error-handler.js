import { ApiError } from '../lib/api-error.js';

export function notFoundHandler(request, response) {
  response.status(404).json({
    success: false,
    error: { code: 'ROUTE_NOT_FOUND', message: 'Route not found' },
  });
}

export function errorHandler(error, request, response, next) {
  if (response.headersSent) {
    return next(error);
  }

  const invalidJson = error.type === 'entity.parse.failed';
  const knownError = error instanceof ApiError;
  const status = invalidJson ? 400 : knownError ? error.status : 500;
  const code = invalidJson
    ? 'INVALID_JSON'
    : knownError
      ? error.code
      : 'INTERNAL_ERROR';
  const entry = {
    code,
    status,
    method: request.method,
    path: request.route?.path ?? request.path,
  };
  // Unexpected failures need the cause to be diagnosable; client errors do
  // not, and their messages may echo user input.
  if (status >= 500)
    request.log?.error?.({ ...entry, err: error }, 'request failed');
  else request.log?.warn?.(entry, 'request rejected');

  const payload = {
    success: false,
    error: {
      code,
      message: invalidJson
        ? 'Request body must contain valid JSON'
        : status >= 500
          ? 'Internal server error'
          : error.message,
      requestId: request.id,
    },
  };
  if (status < 500 && error.details) payload.error.details = error.details;

  return response.status(status).json(payload);
}
