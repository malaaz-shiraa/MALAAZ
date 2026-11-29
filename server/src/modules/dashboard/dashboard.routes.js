import { Router } from 'express';
import {
  requireAuthenticatedStaff,
  requirePermission,
} from '../../middleware/authorization.js';
export function createDashboardRouter(service) {
  const router = Router();
  router.get(
    '/summary',
    requireAuthenticatedStaff,
    requirePermission('dashboard:read'),
    async (request, response) => {
      response.json({
        success: true,
        data: await service.summary(request.auth),
      });
    },
  );
  router.get(
    '/centers',
    requireAuthenticatedStaff,
    requirePermission('dashboard:read'),
    async (request, response) => {
      response.json({
        success: true,
        data: await service.centers(request.auth),
      });
    },
  );
  return router;
}
