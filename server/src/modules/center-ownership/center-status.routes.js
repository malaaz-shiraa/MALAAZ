import { Router } from 'express';
import {
  requireAuthenticatedStaff,
  requireCsrf,
} from '../../middleware/authorization.js';
import { validate } from '../../middleware/validate.js';
import {
  centerOwnershipIdParamsSchema,
  changeCenterStatusSchema,
} from './center-ownership.schemas.js';

// Staff-facing center status. Authorization is decided per center inside the
// service (role + explicit organization ownership); no role-only shortcut.
export function createCenterStatusRouter(controller) {
  const router = Router();
  router.get(
    '/:id/status',
    requireAuthenticatedStaff,
    validate({ params: centerOwnershipIdParamsSchema }),
    controller.statusDetail,
  );
  router.patch(
    '/:id/status',
    requireAuthenticatedStaff,
    requireCsrf,
    validate({
      params: centerOwnershipIdParamsSchema,
      body: changeCenterStatusSchema,
    }),
    controller.changeOwnStatus,
  );
  return router;
}
