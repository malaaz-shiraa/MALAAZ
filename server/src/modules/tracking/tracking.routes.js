import { Router } from 'express';

import { createFixedWindowRateLimiter } from '../../middleware/rate-limit.js';
import { validate } from '../../middleware/validate.js';
import { trackingLookupBodySchema } from './tracking.schemas.js';

export function createTrackingRouter(
  controller,
  {
    rateLimiter = createFixedWindowRateLimiter({
      message: 'Too many tracking lookup attempts',
    }),
  } = {},
) {
  const router = Router();
  router.post(
    '/lookup',
    rateLimiter,
    validate({ body: trackingLookupBodySchema }),
    controller.lookup,
  );
  return router;
}
