import { Router } from 'express';

import { createFixedWindowRateLimiter } from '../../middleware/rate-limit.js';

// Public, aggregate-only figures for the transparency page. Always fresh:
// a new donation or expense shows on the next request.
export function createStatsRouter(
  service,
  {
    rateLimiter = createFixedWindowRateLimiter({
      limit: 60,
      message: 'Too many statistics requests; please retry later',
    }),
  } = {},
) {
  const router = Router();
  router.use(rateLimiter);
  router.get('/public', async (_request, response) => {
    const data = await service.publicStats();
    response.set('Cache-Control', 'no-store');
    response.json({ success: true, data });
  });
  router.get('/shortages', async (_request, response) => {
    const data = await service.shortages();
    response.set('Cache-Control', 'no-store');
    response.json({ success: true, data });
  });
  return router;
}
