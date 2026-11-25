import express from 'express';
import pino from 'pino';

import { errorHandler, notFoundHandler } from './middleware/error-handler.js';

const logger = pino();
export const app = express();

app.disable('x-powered-by');
app.use(express.json({ limit: '100kb' }));
app.use((request, response, next) => {
  request.log = logger;
  next();
});

app.get('/api/v1/health', (request, response) => {
  response.json({
    success: true,
    message: 'MALAZ API is running',
  });
});

app.use(notFoundHandler);
app.use(errorHandler);
