import express from 'express';
import pino from 'pino';

import { env } from './config/env.js';
import { prisma } from './database/prisma.js';
import { createStaffAuthenticator } from './middleware/authorization.js';
import { errorHandler, notFoundHandler } from './middleware/error-handler.js';
import {
  createSecurityHeaders,
  requestContext,
} from './middleware/security-headers.js';
import { createCentersController } from './modules/centers/centers.controller.js';
import { createCentersRepository } from './modules/centers/centers.repository.js';
import { createCentersRouter } from './modules/centers/centers.routes.js';
import { createCentersService } from './modules/centers/centers.service.js';
import { createAssignmentLocationsRepository } from './modules/assignment-locations/assignment-locations.repository.js';
import { createAssignmentLocationsRouter } from './modules/assignment-locations/assignment-locations.routes.js';
import { createAssignmentLocationsService } from './modules/assignment-locations/assignment-locations.service.js';
import { createGuideController } from './modules/guide/guide.controller.js';
import { createGuideRepository } from './modules/guide/guide.repository.js';
import { createGuideRouter } from './modules/guide/guide.routes.js';
import { createGuideService } from './modules/guide/guide.service.js';
import {
  createAiRouter,
  createConfiguredAiService,
} from './modules/ai/index.js';
import {
  createDonationsController,
  createDonationsRouter,
} from './modules/donations/donations.routes.js';
import { createDonationsRepository } from './modules/donations/donations.repository.js';
import { createDonationsService } from './modules/donations/donations.service.js';
import { createStatsRepository } from './modules/stats/stats.repository.js';
import { createStatsRouter } from './modules/stats/stats.routes.js';
import { createStatsService } from './modules/stats/stats.service.js';
import { createRequestsController } from './modules/requests/requests.controller.js';
import { createRequestsRepository } from './modules/requests/requests.repository.js';
import { createRequestsRouter } from './modules/requests/requests.routes.js';
import { createRequestsService } from './modules/requests/requests.service.js';
import { createTrackingController } from './modules/tracking/tracking.controller.js';
import { createTrackingRepository } from './modules/tracking/tracking.repository.js';
import { createTrackingRouter } from './modules/tracking/tracking.routes.js';
import { createTrackingService } from './modules/tracking/tracking.service.js';
import { createAuthController } from './modules/auth/auth.controller.js';
import { createAuthRouter } from './modules/auth/auth.routes.js';
import { createAuthService } from './modules/auth/auth.service.js';
import { createDashboardRouter } from './modules/dashboard/dashboard.routes.js';
import { createDashboardService } from './modules/dashboard/dashboard.service.js';
import { createAdminController } from './modules/admin/admin.controller.js';
import { createAdminRouter } from './modules/admin/admin.routes.js';
import { createAdminService } from './modules/admin/admin.service.js';
import { createCenterOwnershipController } from './modules/center-ownership/center-ownership.controller.js';
import { createCenterOwnershipRouter } from './modules/center-ownership/center-ownership.routes.js';
import { createCenterStatusRouter } from './modules/center-ownership/center-status.routes.js';
import { createCenterOwnershipService } from './modules/center-ownership/center-ownership.service.js';
import {
  createConfiguredConversationService,
  createConversationRouter,
} from './modules/conversation/index.js';

const logger = pino(
  {
    level: process.env.VITEST ? 'silent' : 'info',
    redact: {
      paths: [
        'req.headers.authorization',
        'req.headers.idempotency-key',
        'req.headers.cookie',
        'req.headers.x-csrf-token',
        'request.headers.idempotency-key',
        'request.headers.cookie',
        'request.headers.x-csrf-token',
        'request.body.trackingCode',
        'request.body.requestText',
        'request.body.text',
        'password',
        'passwordConfirmation',
        'currentPassword',
        'newPassword',
        'newPasswordConfirmation',
      ],
      censor: '[redacted]',
    },
  },
  // Synchronous writes so shutdown and crash logs are not lost when the
  // process exits right after logging.
  pino.destination({ dest: 1, sync: true }),
);

export function createApp({
  prismaClient = prisma,
  staffAuthenticator = createStaffAuthenticator(prismaClient),
  centersService,
  assignmentLocationsService,
  guideService,
  requestsService,
  trackingService,
  adminService,
  centerOwnershipService,
  dashboardService,
  aiService,
  conversationService,
  donationsService,
  statsService,
  conversationRateLimiter,
  submissionRateLimiter,
  donationRateLimiter,
  statsRateLimiter,
  trackingRateLimiter,
  trustProxy = env.TRUST_PROXY,
  production = env.NODE_ENV === 'production',
} = {}) {
  const application = express();
  application.disable('x-powered-by');
  // Hop count of trusted reverse proxies; 0 keeps the socket address.
  application.set('trust proxy', trustProxy > 0 ? trustProxy : false);
  application.use(requestContext(logger));
  application.use(createSecurityHeaders({ production }));
  application.use(express.json({ limit: '100kb' }));

  const resolvedCentersService =
    centersService ??
    createCentersService(createCentersRepository(prismaClient));
  const resolvedAssignmentLocationsService =
    assignmentLocationsService ??
    createAssignmentLocationsService(
      createAssignmentLocationsRepository(prismaClient),
    );
  const resolvedAiService =
    aiService ?? createConfiguredAiService({ config: env, logger });
  const resolvedRequestsService =
    requestsService ??
    createRequestsService(createRequestsRepository(prismaClient), {
      aiService: resolvedAiService,
      assignmentLocationsService: resolvedAssignmentLocationsService,
      trackingCodeFormat: env.MALAZ_TRACKING_CODE_FORMAT,
    });
  const resolvedConversationService =
    conversationService ??
    createConfiguredConversationService({
      config: env,
      logger,
      assignmentLocationsService: resolvedAssignmentLocationsService,
    });
  const resolvedGuideService =
    guideService ?? createGuideService(createGuideRepository());
  const resolvedTrackingService =
    trackingService ??
    createTrackingService(createTrackingRepository(prismaClient));
  const resolvedAdminService = adminService ?? createAdminService(prismaClient);
  const resolvedCenterOwnershipService =
    centerOwnershipService ?? createCenterOwnershipService(prismaClient);

  // Liveness: the process is serving requests.
  application.get('/api/v1/health', (_request, response) => {
    response.json({ success: true, message: 'MALAZ API is running' });
  });
  // Readiness: the database answers. Used by load balancers and deploys.
  application.get('/api/v1/health/ready', async (request, response) => {
    try {
      await prismaClient.$queryRaw`SELECT 1`;
      response.json({ success: true, checks: { database: 'ok' } });
    } catch (error) {
      request.log.error({ err: error }, 'readiness check failed');
      response.status(503).json({
        success: false,
        error: { code: 'NOT_READY', message: 'Service is not ready' },
        checks: { database: 'unavailable' },
      });
    }
  });
  application.use(staffAuthenticator);
  application.use(
    '/api/v1/auth',
    createAuthRouter(createAuthController(createAuthService(prismaClient))),
  );
  application.use(
    '/api/v1/dashboard',
    createDashboardRouter(
      dashboardService ?? createDashboardService(prismaClient),
    ),
  );
  application.use(
    '/api/v1/admin',
    createAdminRouter(createAdminController(resolvedAdminService)),
  );
  application.use(
    '/api/v1/admin/centers',
    createCenterOwnershipRouter(
      createCenterOwnershipController(resolvedCenterOwnershipService),
    ),
  );
  application.use(
    '/api/v1/assignment-locations',
    createAssignmentLocationsRouter(resolvedAssignmentLocationsService),
  );
  application.use(
    '/api/v1/centers',
    createCenterStatusRouter(
      createCenterOwnershipController(resolvedCenterOwnershipService),
    ),
  );
  application.use(
    '/api/v1/centers',
    createCentersRouter(createCentersController(resolvedCentersService)),
  );
  application.use(
    '/api/v1/guide',
    createGuideRouter(createGuideController(resolvedGuideService)),
  );
  application.use(
    '/api/v1/requests',
    createRequestsRouter(createRequestsController(resolvedRequestsService), {
      submissionRateLimiter,
    }),
  );
  application.use(
    '/api/v1/donations',
    createDonationsRouter(
      createDonationsController(
        donationsService ??
          createDonationsService(createDonationsRepository(prismaClient)),
      ),
      donationRateLimiter ? { submissionRateLimiter: donationRateLimiter } : {},
    ),
  );
  application.use(
    '/api/v1/stats',
    createStatsRouter(
      statsService ??
        createStatsService(createStatsRepository(prismaClient), {
          shortageThreshold: env.MALAZ_FUNDING_SHORTAGE_THRESHOLD,
        }),
      statsRateLimiter ? { rateLimiter: statsRateLimiter } : {},
    ),
  );
  application.use('/api/v1/ai', createAiRouter(resolvedAiService));
  application.use(
    '/api/v1/conversation',
    createConversationRouter(resolvedConversationService, {
      ...(conversationRateLimiter
        ? { rateLimiter: conversationRateLimiter }
        : {}),
    }),
  );
  application.use(
    '/api/v1/tracking',
    createTrackingRouter(createTrackingController(resolvedTrackingService), {
      rateLimiter: trackingRateLimiter,
    }),
  );

  application.use(notFoundHandler);
  application.use(errorHandler);
  return application;
}

export const app = createApp();
export { logger };
