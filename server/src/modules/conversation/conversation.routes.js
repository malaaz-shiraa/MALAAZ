import { Router } from 'express';

import { createFixedWindowRateLimiter } from '../../middleware/rate-limit.js';
import { validate } from '../../middleware/validate.js';
import { turnRequestSchema } from './conversation.contract.js';

// Public citizen endpoint (no account, like POST /requests): one message in,
// the structured draft and the next question out. It stores nothing,
// creates nothing and never logs the message. Rate limited per client IP.
export function createConversationRouter(
  conversationService,
  {
    rateLimiter = createFixedWindowRateLimiter({
      limit: 40,
      message: 'Too many messages; please wait a moment',
    }),
  } = {},
) {
  const router = Router();
  router.post(
    '/turn',
    rateLimiter,
    validate({ body: turnRequestSchema }),
    async (request, response, next) => {
      try {
        const data = await conversationService.turn(request.validated.body);
        response.json({ success: true, data });
      } catch (error) {
        next(error);
      }
    },
  );
  return router;
}
