import { ApiError } from '../lib/api-error.js';

function safeIssues(error) {
  return error.issues.map((issue) => ({
    field: issue.path.join('.'),
    message: issue.message,
  }));
}

export function validate({ params, query, body, headers }) {
  return (request, _response, next) => {
    const results = {
      params: params?.safeParse(request.params),
      query: query?.safeParse(request.query),
      body: body?.safeParse(request.body),
      headers: headers?.safeParse(request.headers),
    };

    for (const [location, result] of Object.entries(results)) {
      if (!result) continue;
      if (!result.success) {
        return next(
          new ApiError(400, 'VALIDATION_ERROR', 'Invalid request input', {
            location,
            issues: safeIssues(result.error),
          }),
        );
      }
      request.validated ??= {};
      request.validated[location] = result.data;
    }

    return next();
  };
}
