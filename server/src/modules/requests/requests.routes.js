import { Router } from 'express';

import {
  requirePrivilegedStaff,
  requireStaff,
} from '../../middleware/authorization.js';
import { createFixedWindowRateLimiter } from '../../middleware/rate-limit.js';
import { validate } from '../../middleware/validate.js';
import {
  priorityOverrideBodySchema,
  idempotencyHeadersSchema,
  publicRequestBodySchema,
  reassignmentBodySchema,
  reopenBodySchema,
  requestIdParamsSchema,
  requestListQuerySchema,
  statusChangeBodySchema,
  terminalStatusBodySchema,
} from './requests.schemas.js';

export function createRequestsRouter(
  controller,
  { submissionRateLimiter = createFixedWindowRateLimiter({ limit: 5 }) } = {},
) {
  const router = Router();
  router.post(
    '/',
    submissionRateLimiter,
    validate({
      body: publicRequestBodySchema,
      headers: idempotencyHeadersSchema,
    }),
    controller.submitPublic,
  );
  router.use(requireStaff);
  router.get('/', validate({ query: requestListQuerySchema }), controller.list);
  router.get(
    '/:id',
    validate({ params: requestIdParamsSchema }),
    controller.get,
  );
  router.patch(
    '/:id/status',
    validate({ params: requestIdParamsSchema, body: statusChangeBodySchema }),
    controller.changeStatus,
  );
  router.post(
    '/:id/reject',
    validate({ params: requestIdParamsSchema, body: terminalStatusBodySchema }),
    controller.reject,
  );
  router.post(
    '/:id/cancel',
    validate({ params: requestIdParamsSchema, body: terminalStatusBodySchema }),
    controller.cancel,
  );
  router.post(
    '/:id/reopen',
    requirePrivilegedStaff,
    validate({ params: requestIdParamsSchema, body: reopenBodySchema }),
    controller.reopen,
  );
  router.post(
    '/:id/reassign',
    validate({ params: requestIdParamsSchema, body: reassignmentBodySchema }),
    controller.reassign,
  );
  router.post(
    '/:id/priority-overrides',
    validate({
      params: requestIdParamsSchema,
      body: priorityOverrideBodySchema,
    }),
    controller.overridePriority,
  );
  return router;
}
