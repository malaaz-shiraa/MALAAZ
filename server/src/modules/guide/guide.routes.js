import { Router } from 'express';

import { validate } from '../../middleware/validate.js';
import { guideIdParamsSchema, guideListQuerySchema } from './guide.schemas.js';

export function createGuideRouter(controller) {
  const router = Router();
  router.get('/', validate({ query: guideListQuerySchema }), controller.list);
  router.get('/:id', validate({ params: guideIdParamsSchema }), controller.get);
  return router;
}
