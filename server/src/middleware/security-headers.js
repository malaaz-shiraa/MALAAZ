import { randomUUID } from 'node:crypto';

// Public, non-personal content that browsers may revalidate. Everything else
// under /api (staff data, tracking results, submissions) must never be stored
// by browsers or intermediaries. The service worker keeps its own allow-list.
const REVALIDATE_PATHS = [
  /^\/api\/v1\/centers(\/|$)/,
  /^\/api\/v1\/guide(\/|$)/,
];

export function createSecurityHeaders({ production = false } = {}) {
  return (request, response, next) => {
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('X-Frame-Options', 'DENY');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    response.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
    );
    if (production)
      response.setHeader(
        'Strict-Transport-Security',
        'max-age=31536000; includeSubDomains',
      );
    // Staff center-status views live under /centers too and stay no-store.
    const revalidate =
      request.method === 'GET' &&
      !/\/status$/.test(request.path) &&
      REVALIDATE_PATHS.some((pattern) => pattern.test(request.path));
    response.setHeader('Cache-Control', revalidate ? 'no-cache' : 'no-store');
    next();
  };
}

// A per-request identifier ties client reports to server logs without
// logging any request content.
export function requestContext(logger) {
  return (request, response, next) => {
    const incoming = request.get('x-request-id');
    const requestId =
      incoming && /^[A-Za-z0-9-]{8,64}$/.test(incoming)
        ? incoming
        : randomUUID();
    request.id = requestId;
    request.log = logger.child({ requestId });
    response.setHeader('X-Request-Id', requestId);
    next();
  };
}
