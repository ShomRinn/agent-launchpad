import { createApp } from './app.js';
import { env } from './config/index.js';
import { logger } from './utils/logger.js';
import { connectDatabase, disconnectDatabase } from './utils/db.js';
import { connectRedis, disconnectRedis } from './utils/redis.js';
import { pubsub } from './services/cache/pubsub.service.js';
import { botRunner } from './services/bot-runner.service.js';
import { paymentService } from './services/payment.service.js';
import { energyService } from './services/energy.service.js';
import { userService } from './services/user.service.js';
import { revenueService } from './services/revenue.service.js';
import { analyticsService } from './services/analytics.service.js';

const app = createApp();

async function startServer(): Promise<void> {
  try {
    // Connect to database
    await connectDatabase();

    // Connect to Redis
    await connectRedis();

    // Initialize Pub/Sub service
    await pubsub.initialize();
    logger.info('✅ Pub/Sub service initialized');

    // Start bot runner (loads active bots, begins health monitoring)
    await botRunner.start();
    logger.info('✅ Bot runner started');

    // Set up main bot webhook for payments
    await paymentService.setupMainBotWebhook();
    logger.info('✅ Payment webhook configured');

    // Schedule periodic tasks (energy reset, subscription expiry, reminders)
    const periodicTaskTimer = setInterval(() => {
      energyService.resetAllDailyEnergy().catch((err) => logger.error({ err }, 'Energy reset error'));
      userService.expirePlusSubscriptions().catch((err) => logger.error({ err }, 'Plus expiry error'));
      paymentService.sendRenewalReminders().catch((err) => logger.error({ err }, 'Renewal reminder error'));
    }, 60 * 60 * 1000); // every hour

    // Earnings + analytics maintenance (runs once at startup, then every 6 hours).
    // Earnings themselves are written incrementally on each paid message
    // (see revenueService.attributePaidMessage). This job only recomputes
    // the `uniqueUsers` count which can't be deduplicated incrementally.
    const earningsTimer = setInterval(() => {
      revenueService.backfillYesterdayUniqueUsers().catch((err) => logger.error({ err }, 'uniqueUsers backfill error'));
      analyticsService.aggregateYesterdaysAnalytics().catch((err) => logger.error({ err }, 'Analytics aggregation error'));
    }, 6 * 60 * 60 * 1000);

    // Run once immediately on startup
    energyService.resetAllDailyEnergy().catch((err) => logger.error({ err }, 'Initial energy reset error'));
    userService.expirePlusSubscriptions().catch((err) => logger.error({ err }, 'Initial plus expiry error'));
    revenueService.backfillYesterdayUniqueUsers().catch((err) => logger.error({ err }, 'Initial uniqueUsers backfill error'));
    analyticsService.aggregateYesterdaysAnalytics().catch((err) => logger.error({ err }, 'Initial analytics aggregation error'));
    logger.info('✅ Periodic task scheduler started');

    // Start HTTP server
    if (!env.ADMIN_TELEGRAM_IDS.trim()) {
      logger.warn(
        'ADMIN_TELEGRAM_IDS is empty — every /admin route will 403 for everyone, ' +
          'including you. Set it to your Telegram id to reach the operator console.',
      );
    }

    const server = app.listen(env.PORT, env.HOST, () => {
      logger.info(`🚀 Server running at http://${env.HOST}:${env.PORT}`);
      logger.info(`📝 Environment: ${env.NODE_ENV}`);
      logger.info(`🔗 Health check: http://${env.HOST}:${env.PORT}/api/health`);
    });

    // Graceful shutdown
    const shutdown = async (signal: string): Promise<void> => {
      logger.info(`${signal} received, shutting down gracefully...`);

      server.close(async () => {
        logger.info('HTTP server closed');

        try {
          clearInterval(periodicTaskTimer);
          clearInterval(earningsTimer);
          await botRunner.shutdown();
          await pubsub.shutdown();
          await disconnectDatabase();
          await disconnectRedis();
          logger.info('All connections closed');
          process.exit(0);
        } catch (error) {
          logger.error({ error }, 'Error during shutdown');
          process.exit(1);
        }
      });

      // Force exit after 30 seconds
      setTimeout(() => {
        logger.error('Forced shutdown after timeout');
        process.exit(1);
      }, 30000);
    };

    process.on('SIGTERM', () => shutdown('SIGTERM'));
    process.on('SIGINT', () => shutdown('SIGINT'));

    // Handle uncaught exceptions
    process.on('uncaughtException', (error) => {
      logger.fatal({ error }, 'Uncaught exception');
      process.exit(1);
    });

    // Deliberately log-and-continue rather than exit. One process serves the
    // API plus every character bot's webhook, so turning a single stray
    // rejection into a restart takes the whole fleet offline — which is exactly
    // how a malformed webhook header became a remote kill switch. A rejection
    // here is a bug to fix, not a reason to drop everyone else's traffic.
    process.on('unhandledRejection', (reason, promise) => {
      logger.error({ reason, promise }, 'Unhandled rejection — request dropped, process kept alive');
    });
  } catch (error) {
    logger.fatal({ error }, 'Failed to start server');
    process.exit(1);
  }
}

void startServer();
