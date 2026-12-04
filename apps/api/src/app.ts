import { randomUUID } from 'node:crypto';
import express, {
  type Application,
  type ErrorRequestHandler,
  type RequestHandler,
  type Router,
} from 'express';
import pino from 'pino';
import { pinoHttp } from 'pino-http';
import { registerApiRoute } from './modules/identity/permissions.js';

const logger = pino({ level: process.env.LOG_LEVEL ?? 'info' });

export const requestId: RequestHandler = (request, response, next) => {
  const incoming = request.header('x-request-id');
  const id = incoming && /^[a-zA-Z0-9-]{1,80}$/.test(incoming) ? incoming : randomUUID();
  response.setHeader('x-request-id', id);
  response.locals.requestId = id;
  next();
};

const errorHandler: ErrorRequestHandler = (error: unknown, _request, response, next) => {
  if (response.headersSent) {
    next(error);
    return;
  }
  const id = response.locals.requestId as string | undefined;
  logger.error({ err: error, requestId: id }, 'Request failed');
  response.status(500).json({
    code: 'INTERNAL_ERROR',
    message: 'An unexpected error occurred',
    requestId: id ?? 'unknown',
  });
};

export function createApp(
  authRouter?: Router,
  csrfMiddleware?: RequestHandler,
  authMiddleware?: RequestHandler,
  protectedRouters: readonly Router[] = [],
): Application {
  const app = express();
  app.disable('x-powered-by');
  app.use(requestId);
  app.use(
    pinoHttp({
      logger,
      genReqId: (_request, response) => response.locals.requestId as string,
      redact: {
        paths: [
          'req.headers.cookie',
          'req.headers.authorization',
          'req.headers.idempotency-key',
          'req.headers.x-csrf-token',
        ],
        censor: '[Redacted]',
      },
    }),
  );
  app.use(express.json({ limit: '1mb' }));
  registerApiRoute(app, 'get', '/api/health', { kind: 'public' }, (_request, response) =>
    response.json({ status: 'ok' }),
  );
  if (authMiddleware) app.use('/api/v1', authMiddleware);
  if (csrfMiddleware) app.use('/api/v1', csrfMiddleware);
  if (authRouter) app.use('/api/v1/auth', authRouter);
  for (const router of protectedRouters) app.use('/api/v1', router);
  app.use((_request, response) => {
    response.status(404).json({
      code: 'NOT_FOUND',
      message: 'Route not found',
      requestId: response.locals.requestId,
    });
  });
  app.use(errorHandler);
  return app;
}
