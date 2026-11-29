import { ApiError } from '../lib/api-error.js';

const PRUNE_THRESHOLD = 10_000;

export function createFixedWindowRateLimiter({
  limit = 10,
  windowMs = 60_000,
  message = 'Too many requests; please retry later',
} = {}) {
  const buckets = new Map();

  // Drop expired windows so memory stays bounded under many client IPs.
  function prune(now) {
    for (const [key, bucket] of buckets)
      if (bucket.resetAt <= now) buckets.delete(key);
  }

  return (request, response, next) => {
    const now = Date.now();
    if (buckets.size >= PRUNE_THRESHOLD) prune(now);
    const key = request.ip || request.socket?.remoteAddress || 'unknown';
    const current = buckets.get(key);
    const bucket =
      !current || current.resetAt <= now
        ? { count: 0, resetAt: now + windowMs }
        : current;
    bucket.count += 1;
    buckets.set(key, bucket);

    const resetSeconds = Math.max(0, Math.ceil((bucket.resetAt - now) / 1000));
    response.setHeader('RateLimit-Limit', String(limit));
    response.setHeader(
      'RateLimit-Remaining',
      String(Math.max(0, limit - bucket.count)),
    );
    response.setHeader('RateLimit-Reset', String(resetSeconds));

    if (bucket.count > limit) {
      response.setHeader('Retry-After', String(resetSeconds));
      return next(new ApiError(429, 'RATE_LIMITED', message));
    }

    return next();
  };
}
