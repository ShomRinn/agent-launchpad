import { Router, type IRouter, type Request, type Response } from 'express';
import { z } from 'zod';
import { sendSuccess, sendError, ErrorCodes } from '../../utils/response.js';
import { validate } from '../../middleware/validate.js';
import { authenticateJwt } from '../../middleware/telegramAuth.js';
import { paymentRateLimiter } from '../../middleware/rateLimit.js';
import { paymentService, PaymentError } from '../../services/payment.service.js';
import { userService } from '../../services/user.service.js';
import { createChildLogger } from '../../utils/logger.js';
import type { TgPreCheckoutQuery, TgSuccessfulPayment } from '../../utils/telegram-bot.js';
import { mainBotWebhookSecret, verifySecretToken } from '../../utils/webhook-secret.js';
import { asyncHandler } from '../../middleware/asyncHandler.js';
import { parseLimit } from '../../utils/pagination.js';

const logger = createChildLogger('payments-routes');
const router: IRouter = Router();

// ============================================================================
// VALIDATION SCHEMAS
// ============================================================================

// Product IDs are loosely validated as strings — the service layer is the
// source of truth for valid IDs and will reject unknown ones with a clear
// PaymentError. Hardcoding the enum here just creates two places to update.
const createInvoiceSchema = {
  body: z.object({
    productId: z.string().min(1).max(64),
    characterId: z.string().optional(),
  }),
};

const createEnergyInvoiceSchema = {
  body: z.object({
    productId: z.string().min(1).max(64),
    characterId: z.string().optional(),
  }),
};

// ============================================================================
// HELPERS
// ============================================================================

function handlePaymentError(res: Response, error: unknown): void {
  if (error instanceof PaymentError) {
    sendError(res, error.code, error.message, error.statusCode);
    return;
  }
  logger.error({ error }, 'Unexpected payment error');
  sendError(res, ErrorCodes.INTERNAL_ERROR, 'An unexpected error occurred', 500);
}

// ============================================================================
// MAIN BOT WEBHOOK (for payment updates)
// ============================================================================

/**
 * POST /payments/webhook
 * Telegram webhook for the main bot — handles pre_checkout_query and
 * successful_payment updates. Not authenticated via JWT; verified via
 * Telegram webhook secret header.
 */
router.post(
  '/webhook',
  asyncHandler(async (req: Request, res: Response) => {
    // Verified unconditionally. This used to be gated on
    // NODE_ENV === 'production' while docker-compose.yml pins
    // NODE_ENV=development, so on the shipped configuration the payment
    // webhook accepted unsigned updates from anyone who could reach it.
    const secretHeader = req.headers['x-telegram-bot-api-secret-token'] as string | undefined;
    if (!verifyMainBotWebhookSecret(secretHeader)) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }

    // Respond immediately — Telegram expects 200 fast
    res.status(200).json({ ok: true });

    const update = req.body;

    try {
      // pre_checkout_query — MUST answer within 10 seconds
      if (update.pre_checkout_query) {
        const query = update.pre_checkout_query as TgPreCheckoutQuery;
        await paymentService.handlePreCheckoutQuery(query);
        return;
      }

      // successful_payment comes inside a message object
      if (update.message?.successful_payment) {
        const payment = update.message.successful_payment as TgSuccessfulPayment;
        const telegramUserId = update.message.from?.id as number;
        await paymentService.handleSuccessfulPayment(telegramUserId, payment);
        return;
      }

      // refunded_payment comes inside a message object
      if (update.message?.refunded_payment) {
        const refund = update.message.refunded_payment;
        const telegramUserId = update.message.from?.id as number;
        await paymentService.handleRefundedPayment(telegramUserId, refund);
        return;
      }
    } catch (error) {
      logger.error({ error, updateId: update.update_id }, 'Payment webhook handler error');
    }
  }),
);

// ============================================================================
// PRODUCT CATALOG
// ============================================================================

/**
 * GET /payments/products
 * Get the product catalog (energy packs + subscription).
 */
router.get('/products', (_req: Request, res: Response) => {
  const subscriptions = paymentService.getSubscriptionProducts();
  const defaultSub = paymentService.getSubscriptionProduct();
  sendSuccess(res, {
    energy: paymentService.getEnergyProducts(),
    subscriptions,
    // Back-compat: older clients only know about a single `subscription` —
    // return the recommended ("popular") tier there.
    subscription: defaultSub,
  });
});

// ============================================================================
// INVOICE CREATION (authenticated)
// ============================================================================

/**
 * POST /payments/invoice
 * Unified invoice creation endpoint.
 * Body: { productId: "energy_small" | "sub_base" | ..., characterId?: string }
 * Returns: { invoiceLink, transactionId, expiresAt }
 */
router.post(
  '/invoice',
  authenticateJwt,
  paymentRateLimiter,
  validate(createInvoiceSchema),
  async (req: Request, res: Response) => {
    try {
      const userId = req.user!.id;
      const { productId, characterId } = req.body;

      const result = await paymentService.createInvoice(userId, productId, characterId);

      sendSuccess(res, result, 201);
    } catch (error) {
      handlePaymentError(res, error);
    }
  },
);

/**
 * POST /payments/invoices/energy
 * Create an invoice for an energy pack purchase.
 */
router.post(
  '/invoices/energy',
  authenticateJwt,
  paymentRateLimiter,
  validate(createEnergyInvoiceSchema),
  async (req: Request, res: Response) => {
    try {
      const userId = req.user!.id;
      const { productId, characterId } = req.body;

      const result = await paymentService.createEnergyInvoice(userId, productId, characterId);

      sendSuccess(res, result, 201);
    } catch (error) {
      handlePaymentError(res, error);
    }
  },
);

/**
 * POST /payments/invoices/plus
 * Create an invoice for a Plus subscription.
 */
router.post(
  '/invoices/plus',
  authenticateJwt,
  paymentRateLimiter,
  async (req: Request, res: Response) => {
    try {
      const userId = req.user!.id;
      const result = await paymentService.createPlusInvoice(userId);

      sendSuccess(res, result, 201);
    } catch (error) {
      handlePaymentError(res, error);
    }
  },
);

// ============================================================================
// SUBSCRIPTION MANAGEMENT
// ============================================================================

/**
 * GET /payments/plus/status
 * Get the user's Plus subscription status.
 */
router.get(
  '/plus/status',
  authenticateJwt,
  async (req: Request, res: Response) => {
    try {
      const userId = req.user!.id;
      const status = await userService.getPlusStatus(userId);
      sendSuccess(res, status);
    } catch (error) {
      handlePaymentError(res, error);
    }
  },
);

/**
 * POST /payments/plus/cancel
 * Cancel the user's Plus subscription auto-renewal.
 * Plus stays active until the current period ends.
 */
router.post(
  '/plus/cancel',
  authenticateJwt,
  async (req: Request, res: Response) => {
    try {
      const userId = req.user!.id;
      await paymentService.cancelPlusSubscription(userId);

      sendSuccess(res, {
        message: 'Subscription cancelled. Plus remains active until the current period ends.',
      });
    } catch (error) {
      handlePaymentError(res, error);
    }
  },
);

// ============================================================================
// TRANSACTION HISTORY
// ============================================================================

/**
 * GET /payments/transactions
 * Get the user's payment transaction history.
 */
router.get(
  '/transactions',
  authenticateJwt,
  async (req: Request, res: Response) => {
    try {
      const userId = req.user!.id;
      const limit = parseLimit(req.query.limit, { def: 20, max: 100 });
      const cursor = req.query.cursor as string | undefined;

      // Expire stale pending invoices before returning history
      await paymentService.expireStalePendingTransactions(userId);

      const where: Record<string, unknown> = { userId };
      if (cursor) {
        where.createdAt = { lt: new Date(cursor) };
      }

      const transactions = await prisma.starTransaction.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: limit + 1,
        select: {
          id: true,
          type: true,
          status: true,
          starsAmount: true,
          energyAmount: true,
          characterId: true,
          createdAt: true,
          completedAt: true,
        },
      });

      const hasMore = transactions.length > limit;
      if (hasMore) transactions.pop();

      const nextCursor = hasMore
        ? transactions[transactions.length - 1]?.createdAt.toISOString()
        : null;

      sendSuccess(res, {
        transactions,
        nextCursor,
        hasMore,
      });
    } catch (error) {
      handlePaymentError(res, error);
    }
  },
);

// ============================================================================
// HELPERS
// ============================================================================

/**
 * Prisma import for transaction queries in routes.
 */
import { prisma } from '../../utils/db.js';

/**
 * Verify the main bot webhook secret.
 * The secret is an HMAC of "main-bot-webhook" using JWT_SECRET.
 */
function verifyMainBotWebhookSecret(secretToken: string | undefined): boolean {
  return verifySecretToken(secretToken, mainBotWebhookSecret());
}

/**
 * Generate the webhook secret for the main bot.
 * Used when setting up the main bot webhook.
 */
export function getMainBotWebhookSecret(): string {
  return mainBotWebhookSecret();
}

export default router;
