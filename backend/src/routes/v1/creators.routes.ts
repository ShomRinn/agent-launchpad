import { Router, type IRouter, type Request, type Response } from 'express';
import { sendSuccess, sendError, ErrorCodes } from '../../utils/response.js';
import { authenticateJwt } from '../../middleware/telegramAuth.js';
import { revenueService, RevenueError } from '../../services/revenue.service.js';
import { createChildLogger } from '../../utils/logger.js';

const logger = createChildLogger('creators-routes');
const router: IRouter = Router();

// ============================================================================
// HELPERS
// ============================================================================

function handleRevenueError(res: Response, error: unknown): void {
  if (error instanceof RevenueError) {
    sendError(res, error.code, error.message, error.statusCode);
    return;
  }
  logger.error({ error }, 'Unexpected revenue error');
  sendError(res, ErrorCodes.INTERNAL_ERROR, 'An unexpected error occurred', 500);
}

function requireCreator(req: Request, res: Response): boolean {
  if (!req.user?.isCreator) {
    sendError(res, 'NOT_CREATOR', 'Creator account required', 403);
    return false;
  }
  return true;
}

// ============================================================================
// EARNINGS SUMMARY
// ============================================================================

/**
 * GET /creators/earnings/summary
 * Get creator's overall earnings summary.
 */
router.get(
  '/earnings/summary',
  authenticateJwt,
  async (req: Request, res: Response) => {
    if (!requireCreator(req, res)) return;

    try {
      const summary = await revenueService.getCreatorSummary(req.user!.id);
      sendSuccess(res, summary);
    } catch (error) {
      handleRevenueError(res, error);
    }
  },
);

/**
 * GET /creators/earnings/characters
 * Get per-character earnings breakdown.
 */
router.get(
  '/earnings/characters',
  authenticateJwt,
  async (req: Request, res: Response) => {
    if (!requireCreator(req, res)) return;

    try {
      const limit = Math.min(parseInt(req.query.limit as string) || 20, 50);
      const offset = parseInt(req.query.offset as string) || 0;

      const earnings = await revenueService.getCharacterEarnings(req.user!.id, {
        limit,
        offset,
      });

      sendSuccess(res, { earnings });
    } catch (error) {
      handleRevenueError(res, error);
    }
  },
);

/**
 * GET /creators/earnings/history
 * Get earnings history (period-by-period), cursor paginated.
 */
router.get(
  '/earnings/history',
  authenticateJwt,
  async (req: Request, res: Response) => {
    if (!requireCreator(req, res)) return;

    try {
      const limit = Math.min(parseInt(req.query.limit as string) || 20, 100);
      const cursor = req.query.cursor as string | undefined;

      const result = await revenueService.getEarningsHistory(
        req.user!.id,
        limit,
        cursor,
      );

      sendSuccess(res, result);
    } catch (error) {
      handleRevenueError(res, error);
    }
  },
);

// ============================================================================
// WITHDRAWALS
// ============================================================================

/**
 * POST /creators/withdrawals
 * Request a withdrawal of creator earnings.
 */
router.post(
  '/withdrawals',
  authenticateJwt,
  async (req: Request, res: Response) => {
    if (!requireCreator(req, res)) return;

    try {
      const amount = req.body.amount ? parseInt(req.body.amount) : undefined;
      const withdrawal = await revenueService.requestWithdrawal(req.user!.id, amount);

      sendSuccess(res, withdrawal, 201);
    } catch (error) {
      handleRevenueError(res, error);
    }
  },
);

/**
 * GET /creators/withdrawals
 * Get withdrawal history.
 */
router.get(
  '/withdrawals',
  authenticateJwt,
  async (req: Request, res: Response) => {
    if (!requireCreator(req, res)) return;

    try {
      const limit = Math.min(parseInt(req.query.limit as string) || 20, 50);
      const withdrawals = await revenueService.getWithdrawals(req.user!.id, limit);

      sendSuccess(res, { withdrawals });
    } catch (error) {
      handleRevenueError(res, error);
    }
  },
);

export default router;
