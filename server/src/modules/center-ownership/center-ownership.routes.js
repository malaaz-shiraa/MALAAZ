import { Router } from 'express';
import {
  requireAuthenticatedStaff,
  requireCsrf,
  requirePermission,
} from '../../middleware/authorization.js';
import { validate } from '../../middleware/validate.js';
import {
  centerOwnershipIdParamsSchema,
  centerOwnershipListSchema,
  changeCenterOwnershipSchema,
  changeCenterStatusSchema,
} from './center-ownership.schemas.js';
export function createCenterOwnershipRouter(controller) {
  const router = Router();
  router.use(requireAuthenticatedStaff, requirePermission('platform:admin'));
  router.get(
    '/',
    validate({ query: centerOwnershipListSchema }),
    controller.list,
  );
  router.get(
    '/:id/ownership',
    validate({ params: centerOwnershipIdParamsSchema }),
    controller.get,
  );
  router.put(
    '/:id/ownership',
    requireCsrf,
    validate({
      params: centerOwnershipIdParamsSchema,
      body: changeCenterOwnershipSchema,
    }),
    controller.change,
  );
  router.patch(
    '/:id/status',
    requireCsrf,
    validate({
      params: centerOwnershipIdParamsSchema,
      body: changeCenterStatusSchema,
    }),
    controller.changeStatus,
  );
  return router;
}
