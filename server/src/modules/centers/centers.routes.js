import { Router } from 'express';

import { validate } from '../../middleware/validate.js';
import {
  centerIdParamsSchema,
  centerListQuerySchema,
} from './centers.schemas.js';

export function createCentersRouter(controller) {
  const router = Router();
  router.get('/', validate({ query: centerListQuerySchema }), controller.list);
  router.get(
    '/:id',
    validate({ params: centerIdParamsSchema }),
    controller.get,
  );
  return router;
}
