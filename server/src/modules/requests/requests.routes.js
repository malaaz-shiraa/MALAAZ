import { Router } from 'express';

import {
  requirePrivilegedStaff,
  requirePermission,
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
  router.use(requirePermission('requests:read'));
  router.get('/', validate({ query: requestListQuerySchema }), controller.list);
  router.get(
    '/:id',
    validate({ params: requestIdParamsSchema }),
    controller.get,
  );
  router.patch(
    '/:id/status',
    requirePrivilegedStaff,
    validate({ params: requestIdParamsSchema, body: statusChangeBodySchema }),
    controller.changeStatus,
  );
  router.post(
    '/:id/reject',
    requirePrivilegedStaff,
    validate({ params: requestIdParamsSchema, body: terminalStatusBodySchema }),
    controller.reject,
  );
  router.post(
    '/:id/cancel',
    requirePrivilegedStaff,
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
    requirePrivilegedStaff,
    validate({ params: requestIdParamsSchema, body: reassignmentBodySchema }),
    controller.reassign,
  );
  router.post(
    '/:id/priority-overrides',
    requirePrivilegedStaff,
    validate({
      params: requestIdParamsSchema,
      body: priorityOverrideBodySchema,
    }),
    controller.overridePriority,
  );
  return router;
}
