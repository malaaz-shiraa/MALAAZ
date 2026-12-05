import { Router } from 'express';

import { validate } from '../../middleware/validate.js';
import { assignmentLocationListQuerySchema } from './assignment-locations.schemas.js';

export function createAssignmentLocationsRouter(service) {
  const router = Router();
  router.get(
    '/',
    validate({ query: assignmentLocationListQuerySchema }),
    async (request, response) => {
      const result = await service.list(request.validated.query);
      response.json({ success: true, ...result });
    },
  );
  return router;
}
