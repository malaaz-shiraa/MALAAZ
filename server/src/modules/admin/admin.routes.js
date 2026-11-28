import { Router } from 'express';
import {
  requireAuthenticatedStaff,
  requireCsrf,
  requirePermission,
} from '../../middleware/authorization.js';
import { validate } from '../../middleware/validate.js';
import {
  activationSchema,
  createMembershipSchema,
  createOrganizationSchema,
  createStaffSchema,
  idParamsSchema,
  listSchema,
  membershipParamsSchema,
  updateMembershipSchema,
  updateOrganizationSchema,
} from './admin.schemas.js';

export function createAdminRouter(controller) {
  const router = Router();
  router.use(requireAuthenticatedStaff, requirePermission('platform:admin'));
  router.get(
    '/organizations',
    validate({ query: listSchema }),
    controller.listOrganizations,
  );
  router.post(
    '/organizations',
    requireCsrf,
    validate({ body: createOrganizationSchema }),
    controller.createOrganization,
  );
  router.get(
    '/organizations/:id',
    validate({ params: idParamsSchema }),
    controller.getOrganization,
  );
  router.patch(
    '/organizations/:id',
    requireCsrf,
    validate({ params: idParamsSchema, body: updateOrganizationSchema }),
    controller.updateOrganization,
  );
  router.post(
    '/organizations/:id/activation',
    requireCsrf,
    validate({ params: idParamsSchema, body: activationSchema }),
    controller.activateOrganization,
  );
  router.get('/staff', validate({ query: listSchema }), controller.listStaff);
  router.post(
    '/staff',
    requireCsrf,
    validate({ body: createStaffSchema }),
    controller.createStaff,
  );
  router.get(
    '/staff/:id',
    validate({ params: idParamsSchema }),
    controller.getStaff,
  );
  router.post(
    '/staff/:id/activation',
    requireCsrf,
    validate({ params: idParamsSchema, body: activationSchema }),
    controller.activateStaff,
  );
  router.post(
    '/staff/:id/revoke-sessions',
    requireCsrf,
    validate({ params: idParamsSchema }),
    controller.revokeSessions,
  );
  router.post(
    '/staff/:id/memberships',
    requireCsrf,
    validate({ params: idParamsSchema, body: createMembershipSchema }),
    controller.createMembership,
  );
  router.patch(
    '/staff/:id/memberships/:membershipId',
    requireCsrf,
    validate({ params: membershipParamsSchema, body: updateMembershipSchema }),
    controller.updateMembership,
  );
  router.delete(
    '/staff/:id/memberships/:membershipId',
    requireCsrf,
    validate({ params: membershipParamsSchema }),
    controller.deactivateMembership,
  );
  return router;
}
