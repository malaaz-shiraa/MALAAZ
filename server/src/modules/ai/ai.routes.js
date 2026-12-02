import { Router } from 'express';
import { z } from 'zod';

import {
  requireAuthenticatedStaff,
  requireCsrf,
  requirePermission,
} from '../../middleware/authorization.js';
import { createFixedWindowRateLimiter } from '../../middleware/rate-limit.js';
import { validate } from '../../middleware/validate.js';

// The plan's AI contract: POST /classify (AI 1) and POST /priority (AI 2).
// Submissions already call the same providers in-process; these endpoints
// expose them to signed-in staff only (decision: the plan does not specify
// access, and a public text-analysis endpoint would be an abuse vector).
// Nothing is stored.

const text = z.string().trim().min(1).max(5000);
export const classifyBodySchema = z.object({ text }).strict();
export const priorityBodySchema = z
  .object({
    needType: z.enum(['food', 'medical', 'water', 'shelter', 'other']),
    peopleCount: z.number().int().min(1).max(500).nullable().optional(),
    isVulnerable: z.boolean().optional(),
    isUrgent: z.boolean().optional(),
    isRequest: z.boolean().optional(),
    daysWaiting: z.number().int().min(0).max(365).optional(),
  })
  .strict();

export function createAiRouter(
  aiService,
  {
    rateLimiter = createFixedWindowRateLimiter({
      limit: 30,
      message: 'Too many AI requests; please retry later',
    }),
  } = {},
) {
  const router = Router();
  // The test endpoints always use the local deterministic rules: they are
  // synchronous and never send staff-entered text to a remote service.
  const local = aiService.local ?? aiService;
  // Operator check of the configured provider (platform administrators
  // only). Reports the mode and reachability, never the URL or key.
  router.get(
    '/health',
    requireAuthenticatedStaff,
    requirePermission('platform:admin'),
    async (_request, response) => {
      const health = (await aiService.health?.()) ?? { mode: 'mock' };
      response.json({ success: true, data: health });
    },
  );
  router.use(
    requireAuthenticatedStaff,
    requirePermission('requests:read'),
    requireCsrf,
    rateLimiter,
  );
  router.post(
    '/classify',
    validate({ body: classifyBodySchema }),
    (request, response) => {
      const { classification } = local.assessRequest(
        request.validated.body.text,
      );
      response.json({
        success: true,
        data: {
          needType: classification.needType,
          peopleCount: classification.peopleCount,
          isVulnerable: classification.isVulnerable ?? null,
          isUrgent: classification.isUrgent ?? null,
          isRequest: classification.isRequest ?? null,
          provider: classification.provider,
          providerVersion: classification.providerVersion,
          providerMode: classification.providerMode,
        },
      });
    },
  );
  router.post(
    '/priority',
    validate({ body: priorityBodySchema }),
    (request, response) => {
      const priority = local.assessPriority(request.validated.body);
      response.json({
        success: true,
        data: {
          priorityScore: priority.priorityScore,
          priorityReason: priority.priorityReason,
          provider: priority.provider,
          providerVersion: priority.providerVersion,
          providerMode: priority.providerMode,
        },
      });
    },
  );
  return router;
}
