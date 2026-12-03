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
  // Financial summary: expenses at the session's own centers and the
  // donations it may see (all for platform administrators; earmarked for
  // its centers for organization staff). Aggregates only, never donors.
  router.get(
    '/finance',
    requireAuthenticatedStaff,
    requirePermission('dashboard:read'),
    async (request, response) => {
      response.set('Cache-Control', 'no-store');
      response.json({
        success: true,
        data: await service.finance(request.auth),
      });
    },
  );
  return router;
}
