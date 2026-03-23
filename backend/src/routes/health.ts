import { Router, type IRouter } from 'express';
import { prisma } from '../utils/db.js';
import { redis } from '../utils/redis.js';
import { botCache } from '../services/cache/bot.cache.js';
import { sendSuccess, sendError, ErrorCodes } from '../utils/response.js';
import { env } from '../config/index.js';

const router: IRouter = Router();

const startTime = Date.now();

// Basic health check (for load balancers)
router.get('/', (_req, res) => {
  sendSuccess(res, {
    status: 'ok',
    timestamp: new Date().toISOString(),
  });
});

// Liveness probe (is the server running?)
router.get('/live', (_req, res) => {
  sendSuccess(res, {
    status: 'ok',
    uptime: Math.floor((Date.now() - startTime) / 1000),
  });
});

// Readiness probe (is the server ready to accept traffic?)
router.get('/ready', async (_req, res) => {
  const checks: Record<string, { status: 'ok' | 'error'; latency?: number; error?: string }> = {};

  // Check database
  const dbStart = Date.now();
  try {
    await prisma.$queryRaw`SELECT 1`;
    checks.database = { status: 'ok', latency: Date.now() - dbStart };
  } catch (error) {
    checks.database = {
      status: 'error',
      error: error instanceof Error ? error.message : 'Unknown error',
    };
  }

  // Check Redis
  const redisStart = Date.now();
  try {
    await redis.ping();
    checks.redis = { status: 'ok', latency: Date.now() - redisStart };
  } catch (error) {
    checks.redis = {
      status: 'error',
      error: error instanceof Error ? error.message : 'Unknown error',
    };
  }

  const allHealthy = Object.values(checks).every((c) => c.status === 'ok');

  if (allHealthy) {
    sendSuccess(res, {
      status: 'ok',
      timestamp: new Date().toISOString(),
      checks,
    });
  } else {
    sendError(
      res,
      ErrorCodes.SERVICE_UNAVAILABLE,
      'One or more services are unhealthy',
      503,
      checks
    );
  }
});

// Detailed status (for monitoring dashboards)
router.get('/status', async (_req, res) => {
  const checks: Record<string, { status: 'ok' | 'error'; latency?: number; error?: string; details?: unknown }> = {};

  // Check database
  const dbStart = Date.now();
  try {
    const result = await prisma.$queryRaw<{ count: bigint }[]>`SELECT COUNT(*) as count FROM users`;
    checks.database = {
      status: 'ok',
      latency: Date.now() - dbStart,
      details: { userCount: Number(result[0]?.count ?? 0) },
    };
  } catch (error) {
    checks.database = {
      status: 'error',
      error: error instanceof Error ? error.message : 'Unknown error',
    };
  }

  // Check Redis
  const redisStart = Date.now();
  try {
    await redis.ping();
    const info = await redis.info('memory');
    const usedMemory = info.match(/used_memory_human:(\S+)/)?.[1];
    checks.redis = {
      status: 'ok',
      latency: Date.now() - redisStart,
      details: { usedMemory },
    };
  } catch (error) {
    checks.redis = {
      status: 'error',
      error: error instanceof Error ? error.message : 'Unknown error',
    };
  }

  // Bot health summary
  try {
    const botHealth = await botCache.getHealthSummary();
    checks.bots = {
      status: 'ok',
      details: botHealth,
    };
  } catch (error) {
    checks.bots = {
      status: 'error',
      error: error instanceof Error ? error.message : 'Unknown error',
    };
  }

  const allHealthy = Object.values(checks).every((c) => c.status === 'ok');
  const uptimeSeconds = Math.floor((Date.now() - startTime) / 1000);

  sendSuccess(res, {
    status: allHealthy ? 'ok' : 'degraded',
    version: '0.1.0',
    environment: env.NODE_ENV,
    timestamp: new Date().toISOString(),
    uptime: {
      seconds: uptimeSeconds,
      human: formatUptime(uptimeSeconds),
    },
    checks,
  });
});

function formatUptime(seconds: number): string {
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;

  const parts: string[] = [];
  if (days > 0) parts.push(`${days}d`);
  if (hours > 0) parts.push(`${hours}h`);
  if (minutes > 0) parts.push(`${minutes}m`);
  if (secs > 0 || parts.length === 0) parts.push(`${secs}s`);

  return parts.join(' ');
}

export default router;
