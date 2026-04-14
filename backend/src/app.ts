import express from 'express';
import path from 'path';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import { env, isDev } from './config/index.js';
import {
  errorHandler,
  notFoundHandler,
  globalRateLimiter,
  requestContext,
  securityHeaders,
  sanitizeInput,
} from './middleware/index.js';
import routes from './routes/index.js';

// Enable JSON.stringify for BigInt values (Prisma returns BigInt for Int8/BigInt columns)
(BigInt.prototype as unknown as { toJSON: () => string }).toJSON = function (): string {
  return this.toString();
};

export function createApp(): express.Application {
  const app = express();

  // Trust proxy for rate limiting behind reverse proxy
  app.set('trust proxy', 1);

  // Request context (request ID, timing)
  app.use(requestContext);

  // Security middleware
  app.use(helmet());
  app.use(securityHeaders);

  // CORS configuration for Telegram Mini App
  app.use(
    cors({
      origin: isDev
        ? ['http://localhost:3000', 'http://localhost:3001', /\.ngrok.*\.app$/]
        : [env.TELEGRAM_MINI_APP_URL].filter(Boolean) as string[],
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
      allowedHeaders: [
        'Content-Type',
        'Authorization',
        'X-Telegram-Init-Data',
        'X-Request-ID',
      ],
      exposedHeaders: ['X-Request-ID', 'X-Response-Time', 'X-RateLimit-Limit', 'X-RateLimit-Remaining', 'X-RateLimit-Reset'],
    })
  );

  // Body parsing
  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true, limit: '10mb' }));

  // Input sanitization
  app.use(sanitizeInput);

  // Request logging (use morgan in dev, rely on requestContext in prod)
  if (isDev) {
    app.use(morgan('dev'));
  }

  // Rate limiting
  app.use(globalRateLimiter);

  // Serve uploaded files in development (production uses S3/CDN)
  if (isDev) {
    app.use('/uploads', express.static(path.resolve('uploads')));
  }

  // API routes
  app.use('/api', routes);

  // 404 handler
  app.use(notFoundHandler);

  // Error handler
  app.use(errorHandler);

  return app;
}
