import { Router, type IRouter, type Request, type Response } from 'express';
import { z } from 'zod';
import { sendSuccess, sendError, ErrorCodes } from '../../utils/response.js';
import { validate } from '../../middleware/validate.js';
import {
  authenticateJwt,
  requireAdmin,
  requireCharacterOwner,
  requireCreator,
} from '../../middleware/telegramAuth.js';
import { botService, BotServiceError } from '../../services/bot.service.js';
import { botRunner } from '../../services/bot-runner.service.js';
import { messageHandler } from '../../services/message-handler.service.js';
import { createChildLogger } from '../../utils/logger.js';
import type { TgUpdate } from '../../utils/telegram-bot.js';
import { asyncHandler } from '../../middleware/asyncHandler.js';

const logger = createChildLogger('bots-routes');
const router: IRouter = Router();

// ============================================================================
// VALIDATION SCHEMAS
// ============================================================================

const registerBotSchema = {
  body: z.object({
    token: z
      .string()
      .min(1, 'Bot token is required')
      .regex(/^\d{8,10}:[A-Za-z0-9_-]{35}$/, 'Invalid bot token format'),
  }),
};

const rotateBotTokenSchema = {
  body: z.object({
    token: z
      .string()
      .min(1, 'New bot token is required')
      .regex(/^\d{8,10}:[A-Za-z0-9_-]{35}$/, 'Invalid bot token format'),
  }),
};

// ============================================================================
// HELPERS
// ============================================================================

function handleBotServiceError(res: Response, error: unknown): void {
  if (error instanceof BotServiceError) {
    sendError(res, error.code, error.message, error.statusCode);
    return;
  }
  logger.error({ error }, 'Unexpected error in bot route');
  sendError(res, ErrorCodes.INTERNAL_ERROR, 'An unexpected error occurred', 500);
}

// ============================================================================
// WEBHOOK (no auth — Telegram sends secret in header)
// ============================================================================

/**
 * POST /bots/webhook/:characterId
 * Telegram webhook endpoint. Receives updates from Telegram for a specific bot.
 */
router.post(
  '/bots/webhook/:characterId',
  asyncHandler(async (req: Request, res: Response) => {
    const characterId = req.params.characterId as string;

    // Verify webhook secret
    const secretToken = req.headers['x-telegram-bot-api-secret-token'] as string | undefined;
    if (!messageHandler.verifyWebhookSecret(characterId, secretToken)) {
      logger.warn({ characterId }, 'Webhook secret verification failed');
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }

    // Respond immediately to Telegram (they expect 200 within seconds)
    res.status(200).json({ ok: true });

    // Process the update asynchronously
    const update = req.body as TgUpdate;
    messageHandler.handleUpdate(characterId, update).catch((err) =>
      logger.error({ err, characterId, updateId: update.update_id }, 'Webhook handler error'),
    );
  }),
);

// ============================================================================
// AUTHENTICATED ROUTES
// ============================================================================

/**
 * POST /characters/:id/bot/register
 * Register a Telegram bot for a character.
 */
router.post(
  '/characters/:id/bot/register',
  authenticateJwt,
  requireCreator,
  requireCharacterOwner,
  validate(registerBotSchema),
  async (req: Request, res: Response) => {
    try {
      const characterId = req.params.id as string;
      const creatorId = req.user!.id;
      const { token } = req.body;

      const result = await botService.registerBot(characterId, creatorId, token);

      sendSuccess(res, {
        botUsername: result.botUsername,
        botId: result.botId.toString(),
        status: result.botInstance.status,
      }, 201);
    } catch (error) {
      handleBotServiceError(res, error);
    }
  },
);

/**
 * DELETE /characters/:id/bot
 * Unregister a bot from a character.
 */
router.delete(
  '/characters/:id/bot',
  authenticateJwt,
  requireCreator,
  requireCharacterOwner,
  async (req: Request, res: Response) => {
    try {
      const characterId = req.params.id as string;
      const creatorId = req.user!.id;

      await botService.unregisterBot(characterId, creatorId);

      sendSuccess(res, { message: 'Bot unregistered successfully' });
    } catch (error) {
      handleBotServiceError(res, error);
    }
  },
);

/**
 * GET /characters/:id/bot/status
 * Get bot status for a character.
 */
router.get(
  '/characters/:id/bot/status',
  authenticateJwt,
  requireCharacterOwner,
  async (req: Request, res: Response) => {
    try {
      const characterId = req.params.id as string;
      const status = await botService.getBotStatus(characterId);

      sendSuccess(res, status);
    } catch (error) {
      handleBotServiceError(res, error);
    }
  },
);

/**
 * PUT /characters/:id/bot/token
 * Rotate (replace) the bot token.
 */
router.put(
  '/characters/:id/bot/token',
  authenticateJwt,
  requireCreator,
  requireCharacterOwner,
  validate(rotateBotTokenSchema),
  async (req: Request, res: Response) => {
    try {
      const characterId = req.params.id as string;
      const creatorId = req.user!.id;
      const { token } = req.body;

      const result = await botService.rotateToken(characterId, creatorId, token);

      sendSuccess(res, {
        botUsername: result.botUsername,
        message: 'Bot token rotated successfully',
      });
    } catch (error) {
      handleBotServiceError(res, error);
    }
  },
);

/**
 * POST /characters/:id/bot/verify
 * Verify that the stored bot token is still valid.
 */
router.post(
  '/characters/:id/bot/verify',
  authenticateJwt,
  requireCreator,
  requireCharacterOwner,
  async (req: Request, res: Response) => {
    try {
      const characterId = req.params.id as string;
      const result = await botService.verifyToken(characterId);

      sendSuccess(res, {
        valid: result.valid,
        botUsername: result.botUser?.username ?? null,
      });
    } catch (error) {
      handleBotServiceError(res, error);
    }
  },
);

// ============================================================================
// BOT RUNNER MANAGEMENT
// ============================================================================

/**
 * POST /characters/:id/bot/start
 * Start a bot instance (make it go ONLINE).
 */
router.post(
  '/characters/:id/bot/start',
  authenticateJwt,
  requireCreator,
  requireCharacterOwner,
  async (req: Request, res: Response) => {
    try {
      const characterId = req.params.id as string;
      await botRunner.startBot(characterId);
      const status = await botService.getBotStatus(characterId);
      sendSuccess(res, status);
    } catch (error) {
      handleBotServiceError(res, error);
    }
  },
);

/**
 * POST /characters/:id/bot/stop
 * Stop a bot instance (take it OFFLINE).
 */
router.post(
  '/characters/:id/bot/stop',
  authenticateJwt,
  requireCreator,
  requireCharacterOwner,
  async (req: Request, res: Response) => {
    try {
      const characterId = req.params.id as string;
      await botRunner.stopBot(characterId);
      const status = await botService.getBotStatus(characterId);
      sendSuccess(res, status);
    } catch (error) {
      handleBotServiceError(res, error);
    }
  },
);

/**
 * POST /characters/:id/bot/restart
 * Restart a bot instance.
 */
router.post(
  '/characters/:id/bot/restart',
  authenticateJwt,
  requireCreator,
  requireCharacterOwner,
  async (req: Request, res: Response) => {
    try {
      const characterId = req.params.id as string;
      await botRunner.restartBot(characterId);
      const status = await botService.getBotStatus(characterId);
      sendSuccess(res, status);
    } catch (error) {
      handleBotServiceError(res, error);
    }
  },
);

/**
 * GET /bots/runner/stats
 * Get bot runner stats (how many bots managed, statuses, uptime).
 */
router.get(
  '/bots/runner/stats',
  authenticateJwt,
  requireAdmin,
  async (_req: Request, res: Response) => {
    try {
      const stats = botRunner.getStats();
      sendSuccess(res, stats);
    } catch (error) {
      handleBotServiceError(res, error);
    }
  },
);

/**
 * GET /bots/fleet
 * Get detailed status for all managed bots (creator view).
 */
router.get(
  '/bots/fleet',
  authenticateJwt,
  requireAdmin,
  async (req: Request, res: Response) => {
    try {
      const fleet = await botRunner.getFleetStatus();
      const runnerStats = botRunner.getStats();

      sendSuccess(res, { fleet, runner: runnerStats });
    } catch (error) {
      handleBotServiceError(res, error);
    }
  },
);

export default router;
