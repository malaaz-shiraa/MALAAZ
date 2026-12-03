import { Router } from 'express';

import {
  requirePermission,
  requireStaff,
} from '../../middleware/authorization.js';
import { createFixedWindowRateLimiter } from '../../middleware/rate-limit.js';
import { validate } from '../../middleware/validate.js';
import { idempotencyHeadersSchema } from '../requests/requests.schemas.js';
import {
  donationListQuerySchema,
  publicDonationBodySchema,
} from './donations.schemas.js';

export function createDonationsController(service) {
  return {
    async submitPublic(request, response) {
      const result = await service.submitPublic(request.validated.body, {
        idempotencyKey: request.validated.headers['idempotency-key'],
      });
      response.set('Idempotency-Replayed', String(result.replayed));
      response.set('Cache-Control', 'no-store');
      response
        .status(result.replayed ? 200 : 201)
        .json({ success: true, data: result.data });
    },
    async list(request, response) {
      const result = await service.list(request.validated.query);
      response.set('Cache-Control', 'no-store');
      response.json({ success: true, ...result });
    },
  };
}

// POST /donations is public (no account needed to donate) and requires an
// Idempotency-Key (UUID v4): a retry with the same key returns the original
// donation (200, Idempotency-Replayed: true); GET /donations
// lists donors' names and is for staff with donations:read only.
export function createDonationsRouter(
  controller,
  {
    submissionRateLimiter = createFixedWindowRateLimiter({
      limit: 10,
      message: 'Too many donations from this connection; please retry later',
    }),
  } = {},
) {
  const router = Router();
  router.post(
    '/',
    submissionRateLimiter,
    validate({
      headers: idempotencyHeadersSchema,
      body: publicDonationBodySchema,
    }),
    controller.submitPublic,
  );
  router.get(
    '/',
    requireStaff,
    requirePermission('donations:read'),
    validate({ query: donationListQuerySchema }),
    controller.list,
  );
  return router;
}
