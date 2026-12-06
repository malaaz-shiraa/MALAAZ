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
  changeCenterCategoriesSchema,
  changeCenterOwnershipSchema,
  changeCenterStatusSchema,
  changeCenterVerificationSchema,
  createCenterSchema,
  updateCenterSchema,
} from './center-ownership.schemas.js';
export function createCenterOwnershipRouter(controller) {
  const router = Router();
  router.use(requireAuthenticatedStaff, requirePermission('platform:admin'));
  router.get(
    '/',
    validate({ query: centerOwnershipListSchema }),
    controller.list,
  );
  router.post(
    '/',
    requireCsrf,
    validate({ body: createCenterSchema }),
    controller.create,
  );
  router.patch(
    '/:id',
    requireCsrf,
    validate({
      params: centerOwnershipIdParamsSchema,
      body: updateCenterSchema,
    }),
    controller.update,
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
  router.patch(
    '/:id/verification',
    requireCsrf,
    validate({
      params: centerOwnershipIdParamsSchema,
      body: changeCenterVerificationSchema,
    }),
    controller.changeVerification,
  );
  router.patch(
    '/:id/categories',
    requireCsrf,
    validate({
      params: centerOwnershipIdParamsSchema,
      body: changeCenterCategoriesSchema,
    }),
    controller.changeCategories,
  );
  return router;
}
