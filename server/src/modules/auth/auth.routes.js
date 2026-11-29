import { Router } from 'express';
import {
  requireAuthenticatedStaff,
  requireCsrf,
} from '../../middleware/authorization.js';
import { createFixedWindowRateLimiter } from '../../middleware/rate-limit.js';
import { validate } from '../../middleware/validate.js';
import { changePasswordSchema, loginSchema } from './auth.schemas.js';
export function createAuthRouter(controller) {
  const router = Router();
  router.post(
    '/login',
    createFixedWindowRateLimiter({
      limit: 5,
      windowMs: 15 * 60_000,
      message: 'Too many login attempts; please retry later',
    }),
    validate({ body: loginSchema }),
    controller.login,
  );
  router.get('/me', requireAuthenticatedStaff, controller.me);
  router.post(
    '/logout',
    requireAuthenticatedStaff,
    requireCsrf,
    controller.logout,
  );
  router.post(
    '/change-password',
    requireAuthenticatedStaff,
    requireCsrf,
    validate({ body: changePasswordSchema }),
    controller.changePassword,
  );
  return router;
}
