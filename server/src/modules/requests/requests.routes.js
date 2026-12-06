import { Router } from 'express';

import {
  requireCsrf,
  requirePermission,
  requireStaff,
} from '../../middleware/authorization.js';
import { createFixedWindowRateLimiter } from '../../middleware/rate-limit.js';
import { validate } from '../../middleware/validate.js';
import {
  idempotencyHeadersSchema,
  organizationAssignmentBodySchema,
  priorityOverrideBodySchema,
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
  {
    submissionRateLimiter = createFixedWindowRateLimiter({
      limit: 5,
      message: 'Too many submissions; please retry later',
    }),
  } = {},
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
  router.get(
    '/:id/eligible-centers',
    validate({ params: requestIdParamsSchema }),
    controller.listEligibleCenters,
  );
  router.patch(
    '/:id/status',
    requireCsrf,
    validate({ params: requestIdParamsSchema, body: statusChangeBodySchema }),
    controller.changeStatus,
  );
  router.post(
    '/:id/reject',
    requireCsrf,
    validate({ params: requestIdParamsSchema, body: terminalStatusBodySchema }),
    controller.reject,
  );
  router.post(
    '/:id/cancel',
    requireCsrf,
    validate({ params: requestIdParamsSchema, body: terminalStatusBodySchema }),
    controller.cancel,
  );
  router.post(
    '/:id/reopen',
    requireCsrf,
    validate({ params: requestIdParamsSchema, body: reopenBodySchema }),
    controller.reopen,
  );
  router.post(
    '/:id/reassign',
    requireCsrf,
    validate({ params: requestIdParamsSchema, body: reassignmentBodySchema }),
    controller.reassign,
  );
  router.post(
    '/:id/assign-organization',
    requireCsrf,
    requirePermission('platform:admin'),
    validate({
      params: requestIdParamsSchema,
      body: organizationAssignmentBodySchema,
    }),
    controller.assignOrganization,
  );
  router.post(
    '/:id/priority-overrides',
    requireCsrf,
    validate({
      params: requestIdParamsSchema,
      body: priorityOverrideBodySchema,
    }),
    controller.overridePriority,
  );
  router.delete(
    '/:id',
    requireCsrf,
    requirePermission('platform:admin'),
    validate({ params: requestIdParamsSchema }),
    controller.delete,
  );
  return router;
}
