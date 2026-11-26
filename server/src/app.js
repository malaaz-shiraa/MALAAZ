import express from 'express';
import pino from 'pino';

import { prisma } from './database/prisma.js';
import { noStaffAuthenticator } from './middleware/authorization.js';
import { errorHandler, notFoundHandler } from './middleware/error-handler.js';
import { createCentersController } from './modules/centers/centers.controller.js';
import { createCentersRepository } from './modules/centers/centers.repository.js';
import { createCentersRouter } from './modules/centers/centers.routes.js';
import { createCentersService } from './modules/centers/centers.service.js';
import { createRequestsController } from './modules/requests/requests.controller.js';
import { createRequestsRepository } from './modules/requests/requests.repository.js';
import { createRequestsRouter } from './modules/requests/requests.routes.js';
import { createRequestsService } from './modules/requests/requests.service.js';
import { createTrackingController } from './modules/tracking/tracking.controller.js';
import { createTrackingRepository } from './modules/tracking/tracking.repository.js';
import { createTrackingRouter } from './modules/tracking/tracking.routes.js';
import { createTrackingService } from './modules/tracking/tracking.service.js';

const logger = pino({
  level: process.env.VITEST ? 'silent' : 'info',
  redact: {
    paths: [
      'req.headers.authorization',
      'request.body.trackingCode',
      'request.body.requestText',
      'password',
    ],
    censor: '[redacted]',
  },
});

export function createApp({
  prismaClient = prisma,
  staffAuthenticator = noStaffAuthenticator,
  centersService,
  requestsService,
  trackingService,
  trackingRateLimiter,
} = {}) {
  const application = express();
  application.disable('x-powered-by');
  application.set('trust proxy', false);
  application.use(express.json({ limit: '100kb' }));
  application.use((request, _response, next) => {
    request.log = logger;
    next();
  });

  const resolvedCentersService =
    centersService ??
    createCentersService(createCentersRepository(prismaClient));
  const resolvedRequestsService =
    requestsService ??
    createRequestsService(createRequestsRepository(prismaClient));
  const resolvedTrackingService =
    trackingService ??
    createTrackingService(createTrackingRepository(prismaClient));

  application.get('/api/v1/health', (_request, response) => {
    response.json({ success: true, message: 'MALAZ API is running' });
  });
  application.use(
    '/api/v1/centers',
    createCentersRouter(createCentersController(resolvedCentersService)),
  );
  application.use(
    '/api/v1/requests',
    staffAuthenticator,
    createRequestsRouter(createRequestsController(resolvedRequestsService)),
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
