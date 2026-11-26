import { ApiError } from '../lib/api-error.js';

export function createFixedWindowRateLimiter({
  limit = 10,
  windowMs = 60_000,
} = {}) {
  const buckets = new Map();

  return (request, response, next) => {
    const now = Date.now();
    const key = request.ip || request.socket?.remoteAddress || 'unknown';
    const current = buckets.get(key);
    const bucket =
      !current || current.resetAt <= now
        ? { count: 0, resetAt: now + windowMs }
        : current;
    bucket.count += 1;
    buckets.set(key, bucket);

    response.setHeader('RateLimit-Limit', String(limit));
    response.setHeader(
      'RateLimit-Reset',
      String(Math.max(0, Math.ceil((bucket.resetAt - now) / 1000))),
    );

    if (bucket.count > limit) {
      return next(
        new ApiError(429, 'RATE_LIMITED', 'Too many tracking lookup attempts'),
      );
    }

    return next();
  };
}
