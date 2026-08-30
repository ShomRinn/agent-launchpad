import { prisma } from '../utils/db.js';
import { redis } from '../utils/redis.js';
import {
  createInvoiceLink,
  answerPreCheckoutQuery as tgAnswerPreCheckout,
  refundStarPayment,
  editUserStarSubscription,
  getMyStarBalance,
  sendMessage,
  setWebhook,
  TelegramBotApiError,
  type TgPreCheckoutQuery,
  type TgSuccessfulPayment,
} from '../utils/telegram-bot.js';
import { energyService } from './energy.service.js';
import { userService } from './user.service.js';
import { analyticsService } from './analytics.service.js';
import { env } from '../config/index.js';
import { createChildLogger } from '../utils/logger.js';
import { mainBotWebhookSecret } from '../utils/webhook-secret.js';

const logger = createChildLogger('payment-service');

// ============================================================================
// PRODUCT CATALOG
// ============================================================================

export interface EnergyProduct {
  id: string;
  type: 'energy';
  label: string;
  description: string;
  starsPrice: number;
  energyAmount: number;
  bonusPercent: number;
}

export interface SubscriptionProduct {
  id: string;
  type: 'subscription';
  /** Short tier name shown in UI (Mini, Lite, Base, Pro, Ultra). */
  label: string;
  description: string;
  starsPrice: number;
  /** Energy granted on each successful charge (monthly). */
  energyAmount: number;
  periodSeconds: number;
  /** Marketing label — at most one tier should set this. */
  popular?: boolean;
}

export type Product = EnergyProduct | SubscriptionProduct;

const MONTH_SECONDS = 2_592_000; // 30 days

/**
 * One-shot energy packs. Same ⚡/Star rate as subscriptions (5⚡/Star) — the
 * subscription advantage is recurring delivery, not a discount.
 */
const ENERGY_PRODUCTS: EnergyProduct[] = [
  {
    id: 'energy_small',
    type: 'energy',
    label: 'Small',
    description: '750 energy — enough for ~750 chats',
    starsPrice: 150,
    energyAmount: 750,
    bonusPercent: 0,
  },
  {
    id: 'energy_medium',
    type: 'energy',
    label: 'Medium',
    description: '1,750 energy — best for regular chatters',
    starsPrice: 350,
    energyAmount: 1750,
    bonusPercent: 0,
  },
  {
    id: 'energy_large',
    type: 'energy',
    label: 'Large',
    description: '3,500 energy — power users',
    starsPrice: 700,
    energyAmount: 3500,
    bonusPercent: 0,
  },
];

/**
 * Recurring monthly subscriptions. Each tier grants `energyAmount` to the
 * user's bonus pool every billing cycle and keeps `isPlus` active.
 *
 * Pricing model (verified against current API costs, May 2026):
 *   Stars → USD:  1⭐ = $0.020 (user) / $0.013 (platform after Telegram cut)
 *   Energy rate:  5⚡ per ⭐ across all tiers
 *   Profit split: 50/50 platform/bot-owner after API + 20% Telegram referral
 */
const SUBSCRIPTION_PRODUCTS: SubscriptionProduct[] = [
  {
    id: 'sub_mini',
    type: 'subscription',
    label: 'Mini',
    description: '750 energy/month — entry tier',
    starsPrice: 150,
    energyAmount: 750,
    periodSeconds: MONTH_SECONDS,
  },
  {
    id: 'sub_lite',
    type: 'subscription',
    label: 'Lite',
    description: '1,750 energy/month',
    starsPrice: 350,
    energyAmount: 1750,
    periodSeconds: MONTH_SECONDS,
  },
  {
    id: 'sub_base',
    type: 'subscription',
    label: 'Base',
    description: '3,500 energy/month — most popular',
    starsPrice: 700,
    energyAmount: 3500,
    periodSeconds: MONTH_SECONDS,
    popular: true,
  },
  {
    id: 'sub_pro',
    type: 'subscription',
    label: 'Pro',
    description: '7,000 energy/month',
    starsPrice: 1400,
    energyAmount: 7000,
    periodSeconds: MONTH_SECONDS,
  },
  {
    id: 'sub_ultra',
    type: 'subscription',
    label: 'Ultra',
    description: '12,500 energy/month — heaviest users',
    starsPrice: 2500,
    energyAmount: 12500,
    periodSeconds: MONTH_SECONDS,
  },
];

// ============================================================================
// SERVICE
// ============================================================================

class PaymentService {
  // ========================================================================
  // PRODUCT CATALOG
  // ========================================================================

  getEnergyProducts(): EnergyProduct[] {
    return ENERGY_PRODUCTS;
  }

  getSubscriptionProducts(): SubscriptionProduct[] {
    return SUBSCRIPTION_PRODUCTS;
  }

  /**
   * @deprecated kept for callers that still expect a single subscription.
   * Returns the "popular" tier (Base) when one exists, otherwise the first.
   */
  getSubscriptionProduct(): SubscriptionProduct {
    return SUBSCRIPTION_PRODUCTS.find((s) => s.popular) ?? SUBSCRIPTION_PRODUCTS[0]!;
  }

  getAllProducts(): Product[] {
    return [...ENERGY_PRODUCTS, ...SUBSCRIPTION_PRODUCTS];
  }

  getProductById(productId: string): Product | undefined {
    return this.getAllProducts().find((p) => p.id === productId);
  }

  // ========================================================================
  // INVOICE CREATION
  // ========================================================================

  /** How long a pending invoice stays valid before auto-expiring (ms) */
  private static readonly INVOICE_TTL_MS = 30 * 60 * 1000; // 30 minutes

  /**
   * Unified invoice creation.
   * Accepts a product type + optional characterId and returns an invoice link.
   */
  async createInvoice(
    userId: string,
    productId: string,
    characterId?: string,
  ): Promise<{ invoiceLink: string; transactionId: string; expiresAt: string }> {
    const product = this.getProductById(productId);
    if (!product) {
      throw new PaymentError('Invalid product ID', 'INVALID_PRODUCT');
    }

    if (product.type === 'energy') {
      return this.createEnergyInvoice(userId, productId, characterId);
    }

    if (product.type === 'subscription') {
      return this.createSubscriptionInvoice(userId, productId);
    }

    throw new PaymentError('Unknown product type', 'INVALID_PRODUCT');
  }

  /**
   * Create an invoice link for an energy purchase.
   */
  async createEnergyInvoice(
    userId: string,
    productId: string,
    characterId?: string,
  ): Promise<{ invoiceLink: string; transactionId: string; expiresAt: string }> {
    const product = ENERGY_PRODUCTS.find((p) => p.id === productId);
    if (!product) {
      throw new PaymentError('Invalid energy product', 'INVALID_PRODUCT');
    }

    // Verify character exists if provided
    let characterName: string | undefined;
    let characterAvatar: string | null | undefined;
    if (characterId) {
      const character = await prisma.character.findUnique({
        where: { id: characterId },
        select: { id: true, name: true, avatarUrl: true },
      });
      if (!character) {
        throw new PaymentError('Character not found', 'CHARACTER_NOT_FOUND');
      }
      characterName = character.name;
      characterAvatar = character.avatarUrl;
    }

    // Expire stale pending invoices for this user
    await this.expireStalePendingTransactions(userId);

    const expiresAt = new Date(Date.now() + PaymentService.INVOICE_TTL_MS);

    // Create pending transaction
    const transaction = await prisma.starTransaction.create({
      data: {
        userId,
        type: 'ENERGY_PURCHASE',
        status: 'PENDING',
        starsAmount: product.starsPrice,
        energyAmount: product.energyAmount,
        ...(characterId ? { characterId } : {}),
        invoicePayload: this.buildPayload('energy', {
          productId: product.id,
          userId,
          ...(characterId ? { characterId } : {}),
        }),
        metadata: { expiresAt: expiresAt.toISOString() },
      },
    });

    // Create Telegram invoice link — clean up on failure
    let invoiceLink: string;
    try {
      invoiceLink = await createInvoiceLink(env.TELEGRAM_BOT_TOKEN, {
        title: characterName ? `${product.label} — ${characterName}` : product.label,
        description: product.description,
        payload: transaction.invoicePayload!,
        prices: [{ label: product.label, amount: product.starsPrice }],
        photo_url: characterAvatar ?? undefined,
      });
    } catch (error) {
      // Mark the transaction as failed so it doesn't linger
      await prisma.starTransaction.update({
        where: { id: transaction.id },
        data: { status: 'FAILED' },
      });
      if (error instanceof TelegramBotApiError) {
        throw new PaymentError(
          `Failed to create invoice: ${error.description}`,
          'INVOICE_CREATION_FAILED',
        );
      }
      throw error;
    }

    logger.info(
      { userId, productId, characterId, transactionId: transaction.id },
      'Energy invoice created',
    );

    return { invoiceLink, transactionId: transaction.id, expiresAt: expiresAt.toISOString() };
  }

  /**
   * Create an invoice link for a subscription tier (Mini/Lite/Base/Pro/Ultra).
   */
  async createSubscriptionInvoice(
    userId: string,
    productId: string,
  ): Promise<{ invoiceLink: string; transactionId: string; expiresAt: string }> {
    const product = SUBSCRIPTION_PRODUCTS.find((s) => s.id === productId);
    if (!product) {
      throw new PaymentError('Invalid subscription tier', 'INVALID_PRODUCT');
    }

    // Block duplicate active subs — users must cancel + wait for current period to end.
    const user = await userService.getUserById(userId);
    if (user?.isPlus && user.plusExpiresAt && user.plusExpiresAt > new Date()) {
      throw new PaymentError(
        'You already have an active subscription. Cancel auto-renewal first or wait for it to expire.',
        'ALREADY_SUBSCRIBED',
      );
    }

    await this.expireStalePendingTransactions(userId);

    const expiresAt = new Date(Date.now() + PaymentService.INVOICE_TTL_MS);

    // Create pending transaction. Tier id lives in invoicePayload so the
    // success handler knows which energy grant to apply.
    const transaction = await prisma.starTransaction.create({
      data: {
        userId,
        type: 'PLUS_SUBSCRIPTION',
        status: 'PENDING',
        starsAmount: product.starsPrice,
        energyAmount: product.energyAmount,
        invoicePayload: this.buildPayload('sub', { userId, productId: product.id }),
        metadata: { expiresAt: expiresAt.toISOString(), tier: product.id },
      },
    });

    let invoiceLink: string;
    try {
      invoiceLink = await createInvoiceLink(env.TELEGRAM_BOT_TOKEN, {
        title: `${product.label} — Agent Launchpad`,
        description: product.description,
        payload: transaction.invoicePayload!,
        prices: [{ label: product.label, amount: product.starsPrice }],
        subscription_period: product.periodSeconds,
      });
    } catch (error) {
      await prisma.starTransaction.update({
        where: { id: transaction.id },
        data: { status: 'FAILED' },
      });
      if (error instanceof TelegramBotApiError) {
        throw new PaymentError(
          `Failed to create invoice: ${error.description}`,
          'INVOICE_CREATION_FAILED',
        );
      }
      throw error;
    }

    logger.info(
      { userId, productId: product.id, transactionId: transaction.id },
      'Subscription invoice created',
    );

    return { invoiceLink, transactionId: transaction.id, expiresAt: expiresAt.toISOString() };
  }

  /** @deprecated use createSubscriptionInvoice instead */
  async createPlusInvoice(
    userId: string,
  ): Promise<{ invoiceLink: string; transactionId: string; expiresAt: string }> {
    return this.createSubscriptionInvoice(userId, this.getSubscriptionProduct().id);
  }

  // ========================================================================
  // WEBHOOK HANDLERS
  // ========================================================================

  /**
   * Handle pre_checkout_query from Telegram.
   * Must respond within 10 seconds — validate and approve/reject.
   */
  async handlePreCheckoutQuery(query: TgPreCheckoutQuery): Promise<void> {
    const payload = query.invoice_payload;
    const telegramUserId = query.from.id;

    try {
      // Verify currency
      if (query.currency !== 'XTR') {
        await tgAnswerPreCheckout(env.TELEGRAM_BOT_TOKEN, query.id, false, 'Only Telegram Stars payments are supported.');
        return;
      }

      // Parse and validate the payload
      const parsed = this.parsePayload(payload);

      // Verify the user exists
      const user = await userService.getUserByTelegramId(BigInt(telegramUserId));
      if (!user) {
        await tgAnswerPreCheckout(env.TELEGRAM_BOT_TOKEN, query.id, false, 'User not found. Please open the app first.');
        return;
      }

      // Find the pending transaction
      const transaction = await prisma.starTransaction.findFirst({
        where: {
          invoicePayload: payload,
          status: 'PENDING',
        },
      });

      if (!transaction) {
        // Payload might be from a subscription renewal — allow it
        if (parsed.type === 'plus' || parsed.type === 'sub') {
          await tgAnswerPreCheckout(env.TELEGRAM_BOT_TOKEN, query.id, true);
          return;
        }
        await tgAnswerPreCheckout(env.TELEGRAM_BOT_TOKEN, query.id, false, 'Invoice expired. Please create a new one.');
        return;
      }

      // Check invoice expiry
      const meta = transaction.metadata as Record<string, unknown> | null;
      if (meta?.expiresAt) {
        const expiresAt = new Date(meta.expiresAt as string);
        if (expiresAt < new Date()) {
          await prisma.starTransaction.update({
            where: { id: transaction.id },
            data: { status: 'FAILED' },
          });
          await tgAnswerPreCheckout(env.TELEGRAM_BOT_TOKEN, query.id, false, 'Invoice expired. Please create a new one.');
          return;
        }
      }

      // Verify amounts match
      if (query.total_amount !== transaction.starsAmount) {
        await tgAnswerPreCheckout(env.TELEGRAM_BOT_TOKEN, query.id, false, 'Price mismatch. Please create a new invoice.');
        return;
      }

      // All good — approve
      await tgAnswerPreCheckout(env.TELEGRAM_BOT_TOKEN, query.id, true);

      logger.info(
        { telegramUserId, payload, amount: query.total_amount },
        'Pre-checkout approved',
      );
    } catch (error) {
      logger.error({ error, telegramUserId, payload }, 'Pre-checkout handler error');
      // On any error, approve — better to handle issues post-payment than block the user
      try {
        await tgAnswerPreCheckout(env.TELEGRAM_BOT_TOKEN, query.id, true);
      } catch {
        // If even this fails, Telegram will auto-reject after 10s
      }
    }
  }

  /**
   * Handle successful_payment from Telegram.
   * Credit energy or activate Plus subscription.
   */
  async handleSuccessfulPayment(
    telegramUserId: number,
    payment: TgSuccessfulPayment,
  ): Promise<void> {
    const payload = payment.invoice_payload;
    const chargeId = payment.telegram_payment_charge_id;

    logger.info(
      {
        telegramUserId,
        chargeId,
        amount: payment.total_amount,
        currency: payment.currency,
        isRecurring: payment.is_recurring,
        isFirstRecurring: payment.is_first_recurring,
      },
      'Processing successful payment',
    );

    // Telegram Stars invoices are always XTR. Anything else did not come from
    // the Stars rail we issued the invoice on, so it buys nothing.
    if (payment.currency !== 'XTR') {
      logger.error(
        { telegramUserId, chargeId, currency: payment.currency },
        'Rejected payment: currency is not XTR',
      );
      return;
    }

    // Deduplicate — check if we already processed this charge
    const existing = await prisma.starTransaction.findUnique({
      where: { telegramPaymentId: chargeId },
    });
    if (existing && existing.status === 'COMPLETED') {
      logger.warn({ chargeId }, 'Duplicate payment notification, skipping');
      return;
    }

    // Get user
    const user = await userService.getUserByTelegramId(BigInt(telegramUserId));
    if (!user) {
      logger.error({ telegramUserId, chargeId }, 'Payment from unknown user');
      return;
    }

    const parsed = this.parsePayload(payload);

    if (parsed.type === 'energy') {
      await this.processEnergyPayment(user.id, telegramUserId, chargeId, payment, parsed);
    } else if (parsed.type === 'sub' || parsed.type === 'plus') {
      // `plus` is the legacy single-tier payload; treat as Base tier.
      await this.processSubscriptionPayment(user.id, telegramUserId, chargeId, payment, parsed);
    } else {
      logger.warn({ payload, chargeId }, 'Unknown payment type');
    }
  }

  /**
   * Handle a refunded payment notification.
   */
  async handleRefundedPayment(
    telegramUserId: number,
    refund: { telegram_payment_charge_id: string; total_amount: number; invoice_payload: string },
  ): Promise<void> {
    const chargeId = refund.telegram_payment_charge_id;

    logger.info({ telegramUserId, chargeId, amount: refund.total_amount }, 'Payment refunded');

    const transaction = await prisma.starTransaction.findUnique({
      where: { telegramPaymentId: chargeId },
    });

    if (!transaction) {
      logger.warn({ chargeId }, 'Refund for an unknown charge');
      return;
    }

    if (transaction.status === 'REFUNDED') {
      logger.info({ chargeId }, 'Refund already processed, skipping');
      return;
    }

    // Reverse the grant in the same transaction that marks the row REFUNDED.
    //
    // This used to flip the status and stop, with a comment saying the
    // clawback was "a business decision". In practice it meant: buy 3,500
    // energy, refund it through Telegram, keep the energy. Same for Plus —
    // the subscription stayed active for the rest of the period, paid for
    // with money that had been returned.
    //
    // Balances clamp at zero rather than going negative. If the energy is
    // already spent, that spend is a loss to absorb; a negative balance would
    // silently lock the account out of the free daily allowance too.
    await prisma.$transaction(async (tx) => {
      await tx.starTransaction.update({
        where: { id: transaction.id },
        data: { status: 'REFUNDED', updatedAt: new Date() },
      });

      const user = await tx.user.findUnique({
        where: { id: transaction.userId },
        select: { bonusEnergy: true },
      });
      if (!user) return;

      const granted = transaction.energyAmount ?? 0;
      const clawback = Math.min(granted, user.bonusEnergy);

      const data: { bonusEnergy?: number; isPlus?: boolean; plusExpiresAt?: null } = {};
      if (clawback > 0) data.bonusEnergy = user.bonusEnergy - clawback;

      if (transaction.type === 'PLUS_SUBSCRIPTION') {
        data.isPlus = false;
        data.plusExpiresAt = null;
      }

      if (Object.keys(data).length > 0) {
        await tx.user.update({ where: { id: transaction.userId }, data });
      }

      logger.info(
        {
          chargeId,
          userId: transaction.userId,
          granted,
          clawedBack: clawback,
          unrecovered: granted - clawback,
          plusRevoked: transaction.type === 'PLUS_SUBSCRIPTION',
        },
        'Refund reversed',
      );
    });

    await Promise.all([
      energyService.invalidateUserEnergy(transaction.userId),
      userService.invalidateUserCache(transaction.userId),
    ]);
  }

  // ========================================================================
  // REFUNDS
  // ========================================================================

  /**
   * Initiate a refund for a transaction.
   */
  async refund(transactionId: string, adminUserId?: string): Promise<void> {
    const transaction = await prisma.starTransaction.findUnique({
      where: { id: transactionId },
      include: { user: { select: { telegramId: true } } },
    });

    if (!transaction) {
      throw new PaymentError('Transaction not found', 'NOT_FOUND');
    }

    if (transaction.status !== 'COMPLETED') {
      throw new PaymentError('Only completed transactions can be refunded', 'INVALID_STATUS');
    }

    if (!transaction.telegramPaymentId) {
      throw new PaymentError('Transaction has no Telegram payment ID', 'NO_CHARGE_ID');
    }

    try {
      await refundStarPayment(
        env.TELEGRAM_BOT_TOKEN,
        Number(transaction.user.telegramId),
        transaction.telegramPaymentId,
      );
    } catch (error) {
      if (error instanceof TelegramBotApiError) {
        throw new PaymentError(`Refund failed: ${error.description}`, 'REFUND_FAILED');
      }
      throw error;
    }

    await prisma.starTransaction.update({
      where: { id: transactionId },
      data: {
        status: 'REFUNDED',
        metadata: {
          ...(transaction.metadata as Record<string, unknown> ?? {}),
          refundedBy: adminUserId ?? 'system',
          refundedAt: new Date().toISOString(),
        },
      },
    });

    logger.info({ transactionId, chargeId: transaction.telegramPaymentId }, 'Refund processed');
  }

  // ========================================================================
  // SUBSCRIPTION MANAGEMENT
  // ========================================================================

  /**
   * Cancel a user's Plus subscription auto-renewal.
   */
  async cancelPlusSubscription(userId: string): Promise<void> {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { telegramId: true, isPlus: true, plusExpiresAt: true },
    });

    if (!user || !user.isPlus) {
      throw new PaymentError('No active subscription', 'NO_SUBSCRIPTION');
    }

    // Find the most recent subscription payment
    const lastSubPayment = await prisma.starTransaction.findFirst({
      where: {
        userId,
        type: 'PLUS_SUBSCRIPTION',
        status: 'COMPLETED',
      },
      orderBy: { completedAt: 'desc' },
    });

    if (!lastSubPayment?.telegramPaymentId) {
      throw new PaymentError('No subscription charge found', 'NO_CHARGE_ID');
    }

    try {
      await editUserStarSubscription(
        env.TELEGRAM_BOT_TOKEN,
        Number(user.telegramId),
        lastSubPayment.telegramPaymentId,
        true,
      );
    } catch (error) {
      if (error instanceof TelegramBotApiError) {
        throw new PaymentError(
          `Failed to cancel subscription: ${error.description}`,
          'CANCEL_FAILED',
        );
      }
      throw error;
    }

    // Mark in metadata that cancellation was requested — Plus stays active until expiry
    await prisma.starTransaction.update({
      where: { id: lastSubPayment.id },
      data: {
        metadata: {
          ...(lastSubPayment.metadata as Record<string, unknown> ?? {}),
          cancelledAt: new Date().toISOString(),
        },
      },
    });

    logger.info({ userId }, 'Plus subscription cancellation requested');
  }

  /**
   * Send renewal reminders to users whose Plus expires within 24 hours.
   * Should be called periodically (e.g. every 6 hours).
   */
  async sendRenewalReminders(): Promise<number> {
    const expiringSoon = await userService.getUsersExpiringWithin(24);
    let sent = 0;

    for (const user of expiringSoon) {
      // Skip if we already sent a reminder for this period
      const reminderKey = `plus_reminder:${user.id}:${user.plusExpiresAt.toISOString().slice(0, 10)}`;
      const alreadySent = await redis.get(reminderKey);
      if (alreadySent) continue;

      const expDate = user.plusExpiresAt.toLocaleDateString('en-US', {
        month: 'short', day: 'numeric',
      });

      try {
        await sendMessage(env.TELEGRAM_BOT_TOKEN, {
          chat_id: Number(user.telegramId),
          text:
            `⏰ Your subscription expires on ${expDate}.\n\n` +
            `If auto-renewal is on, you're all set! Otherwise, renew to keep your monthly energy.`,
        });

        // Mark reminder sent (TTL = 48h to avoid resending)
        await redis.setex(reminderKey, 48 * 60 * 60, '1');
        sent++;
      } catch (error) {
        logger.warn({ error, userId: user.id }, 'Failed to send renewal reminder');
      }
    }

    if (sent > 0) {
      logger.info({ sent }, 'Renewal reminders sent');
    }

    return sent;
  }

  /**
   * Get the main bot's Star balance.
   */
  async getBotStarBalance(): Promise<{ amount: number }> {
    const result = await getMyStarBalance(env.TELEGRAM_BOT_TOKEN);
    return { amount: result.amount };
  }

  // ========================================================================
  // INTERNAL: PAYMENT PROCESSING
  // ========================================================================

  private async processEnergyPayment(
    userId: string,
    telegramUserId: number,
    chargeId: string,
    payment: TgSuccessfulPayment,
    parsed: { type: string; data: Record<string, string> },
  ): Promise<void> {
    const characterId = parsed.data.characterId;
    const productId = parsed.data.productId;
    const product = ENERGY_PRODUCTS.find((p) => p.id === productId);

    if (!product) {
      logger.error({ chargeId, parsed }, 'Invalid energy payment payload');
      return;
    }

    // The payload says WHAT was bought; the charge says what was PAID. Trusting
    // the payload alone let a forged webhook name the largest pack at any price.
    if (payment.total_amount !== product.starsPrice) {
      logger.error(
        {
          chargeId,
          productId: product.id,
          expectedStars: product.starsPrice,
          paidStars: payment.total_amount,
        },
        'Rejected payment: amount does not match the product price',
      );
      return;
    }

    // Mark the payment COMPLETED and credit the energy in ONE transaction.
    //
    // These used to be separate statements, and the credit went through
    // energyService.addBonusEnergy, which swallows every error and returns
    // { success: false } — a return the caller ignored. A transient failure
    // therefore left a COMPLETED transaction, no energy, and an "energy added"
    // confirmation sent to the user. The webhook had already 200'd so Telegram
    // never redelivered, and the duplicate guard skipped any manual replay.
    //
    // Either both land or neither does, and a failure propagates so the
    // confirmation below is never reached.
    await prisma.$transaction(async (tx) => {
      await tx.starTransaction.upsert({
        where: { telegramPaymentId: chargeId },
        create: {
          userId,
          telegramPaymentId: chargeId,
          invoicePayload: payment.invoice_payload,
          type: 'ENERGY_PURCHASE',
          status: 'COMPLETED',
          starsAmount: payment.total_amount,
          energyAmount: product.energyAmount,
          ...(characterId ? { characterId } : {}),
          completedAt: new Date(),
        },
        update: {
          telegramPaymentId: chargeId,
          status: 'COMPLETED',
          completedAt: new Date(),
        },
      });

      // Energy is a single global pool — credit the user, regardless of which
      // character page the purchase came from.
      await tx.user.update({
        where: { id: userId },
        data: { bonusEnergy: { increment: product.energyAmount } },
      });
    });

    // Cache invalidation happens after commit: doing it inside the transaction
    // could publish a balance that then rolls back.
    //
    // BOTH caches: the credit is a direct `tx.user.update`, so it bypasses
    // userService and leaves the cached User row (which getEnergyBalance reads
    // through) holding the pre-purchase bonusEnergy.
    await Promise.all([
      energyService.invalidateUserEnergy(userId),
      userService.invalidateUserCache(userId),
    ]);

    if (characterId) {
      // Note: character.totalRevenue is now incremented per consumed-⚡ via
      // revenueService.attributePaidMessage — NOT here on the purchase. The
      // purchase is just a top-up; revenue accrues to whichever bot the user
      // actually spends the energy on.
      analyticsService.trackPaymentEvent(characterId, userId, 'energy', payment.total_amount).catch(() => {});
    }

    // Send confirmation to user
    let characterName = 'all characters';
    if (characterId) {
      const character = await prisma.character.findUnique({
        where: { id: characterId },
        select: { name: true },
      });
      characterName = character?.name ?? 'your character';
    }
    await this.sendPaymentConfirmation(telegramUserId, 'energy', {
      energy: product.energyAmount,
      stars: payment.total_amount,
      characterName,
    });

    logger.info(
      { userId, characterId, productId, energy: product.energyAmount, stars: payment.total_amount },
      'Energy purchase completed',
    );
  }

  private async processSubscriptionPayment(
    userId: string,
    telegramUserId: number,
    chargeId: string,
    payment: TgSuccessfulPayment,
    parsed: { type: string; data: Record<string, string> },
  ): Promise<void> {
    const expiresAt = payment.subscription_expiration_date
      ? new Date(payment.subscription_expiration_date * 1000)
      : new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

    // Resolve which tier this is. Renewals don't carry our `productId` payload
    // because Telegram replays the original invoicePayload — but tier_id is
    // also stashed in the original transaction's metadata for lookup.
    const productId = parsed.data.productId;
    let tier = productId
      ? SUBSCRIPTION_PRODUCTS.find((s) => s.id === productId)
      : undefined;

    if (!tier) {
      // Try to recover tier from a prior transaction with the same payload.
      const prior = await prisma.starTransaction.findFirst({
        where: { userId, invoicePayload: payment.invoice_payload, type: 'PLUS_SUBSCRIPTION' },
        orderBy: { createdAt: 'desc' },
      });
      const priorTier = (prior?.metadata as Record<string, unknown> | null)?.tier as string | undefined;
      tier = priorTier ? SUBSCRIPTION_PRODUCTS.find((s) => s.id === priorTier) : undefined;
    }

    // Final fallback: legacy `plus` payload or anything we can't resolve →
    // pick the tier whose starsPrice matches the charge.
    if (!tier) {
      tier = SUBSCRIPTION_PRODUCTS.find((s) => s.starsPrice === payment.total_amount);
    }

    if (!tier) {
      logger.error(
        { userId, chargeId, amount: payment.total_amount, payload: payment.invoice_payload },
        'Rejected subscription: cannot resolve a tier for this payload',
      );
      return;
    }

    // Guard the amount, but keep renewals working: Telegram replays the
    // original charge, so a tier whose price changed later must still renew at
    // the price the subscriber originally locked in.
    const priorCharge = await prisma.starTransaction.findFirst({
      where: { userId, invoicePayload: payment.invoice_payload, type: 'PLUS_SUBSCRIPTION' },
      orderBy: { createdAt: 'desc' },
      select: { starsAmount: true },
    });

    if (
      payment.total_amount !== tier.starsPrice &&
      payment.total_amount !== priorCharge?.starsAmount
    ) {
      logger.error(
        {
          userId,
          chargeId,
          tier: tier.id,
          expectedStars: tier.starsPrice,
          paidStars: payment.total_amount,
        },
        'Rejected subscription: amount matches neither the tier price nor the original charge',
      );
      return;
    }

    const subscriptionTransaction = {
      where: { telegramPaymentId: chargeId },
      create: {
        userId,
        telegramPaymentId: chargeId,
        invoicePayload: payment.invoice_payload,
        type: 'PLUS_SUBSCRIPTION' as const,
        status: 'COMPLETED' as const,
        starsAmount: payment.total_amount,
        energyAmount: tier.energyAmount,
        completedAt: new Date(),
        metadata: {
          tier: tier.id,
          isRecurring: payment.is_recurring ?? false,
          isFirstRecurring: payment.is_first_recurring ?? false,
          expiresAt: expiresAt.toISOString(),
        },
      },
      update: {
        telegramPaymentId: chargeId,
        status: 'COMPLETED' as const,
        energyAmount: tier.energyAmount,
        completedAt: new Date(),
        metadata: {
          tier: tier.id,
          isRecurring: payment.is_recurring ?? false,
          isFirstRecurring: payment.is_first_recurring ?? false,
          expiresAt: expiresAt.toISOString(),
        },
      },
    };

    // Mark COMPLETED, activate/extend the subscription and grant the monthly
    // energy in ONE transaction — same reasoning as the energy path above: a
    // partial apply left a paid-for subscription with no energy, or energy
    // with no Plus, and the user was told it all worked.
    await prisma.$transaction(async (tx) => {
      await tx.starTransaction.upsert(subscriptionTransaction);
      await tx.user.update({
        where: { id: userId },
        data: {
          isPlus: true,
          plusExpiresAt: expiresAt,
          bonusEnergy: { increment: tier.energyAmount },
        },
      });
    });

    await Promise.all([
      energyService.invalidateUserEnergy(userId),
      userService.invalidateUserCache(userId),
    ]);

    analyticsService
      .trackPaymentEvent('platform', userId, 'subscription', payment.total_amount)
      .catch(() => {});

    const label = payment.is_first_recurring
      ? `${tier.label} subscription activated`
      : payment.is_recurring
        ? `${tier.label} subscription renewed`
        : `${tier.label} subscription activated`;

    await this.sendPaymentConfirmation(telegramUserId, 'plus', {
      tier: tier.label,
      energy: tier.energyAmount,
      stars: payment.total_amount,
      expiresAt: expiresAt.toISOString(),
      isRenewal: !!payment.is_recurring && !payment.is_first_recurring,
    });

    logger.info(
      { userId, telegramUserId, chargeId, tier: tier.id, energy: tier.energyAmount, expiresAt: expiresAt.toISOString() },
      label,
    );
  }

  // ========================================================================
  // INVOICE EXPIRATION
  // ========================================================================

  /**
   * Mark old PENDING invoices as FAILED so they don't accumulate.
   *
   * Scoped to purchase types on purpose. CREATOR_PAYOUT rows share this model
   * and are legitimately PENDING for as long as a payout takes to settle —
   * far longer than an invoice TTL. Without the type guard this swept them
   * into FAILED, which re-opened the creator's balance for a second
   * withdrawal and disarmed the duplicate guard in revenue.service. It runs
   * from GET /payments/transactions too, so a creator only had to look at
   * their own history to trigger it.
   */
  async expireStalePendingTransactions(userId: string): Promise<void> {
    const cutoff = new Date(Date.now() - PaymentService.INVOICE_TTL_MS);
    const { count } = await prisma.starTransaction.updateMany({
      where: {
        userId,
        type: { in: ['ENERGY_PURCHASE', 'PLUS_SUBSCRIPTION'] },
        status: 'PENDING',
        createdAt: { lt: cutoff },
      },
      data: { status: 'FAILED' },
    });
    if (count > 0) {
      logger.debug({ userId, expired: count }, 'Expired stale pending invoices');
    }
  }

  // ========================================================================
  // PAYLOAD HELPERS
  // ========================================================================

  /**
   * Build a structured invoice payload string.
   * Format: type:key1=value1;key2=value2
   */
  private buildPayload(type: string, data: Record<string, string>): string {
    const pairs = Object.entries(data)
      .map(([k, v]) => `${k}=${v}`)
      .join(';');
    return `${type}:${pairs}`;
  }

  /**
   * Parse an invoice payload string back into type + data.
   */
  private parsePayload(payload: string): { type: string; data: Record<string, string> } {
    const colonIdx = payload.indexOf(':');
    if (colonIdx === -1) {
      return { type: payload, data: {} };
    }

    const type = payload.slice(0, colonIdx);
    const rest = payload.slice(colonIdx + 1);
    const data: Record<string, string> = {};

    for (const pair of rest.split(';')) {
      const eqIdx = pair.indexOf('=');
      if (eqIdx > 0) {
        data[pair.slice(0, eqIdx)] = pair.slice(eqIdx + 1);
      }
    }

    return { type, data };
  }

  // ========================================================================
  // CONFIRMATION MESSAGES
  // ========================================================================

  /**
   * Send a payment confirmation message to the user via the main bot.
   */
  private async sendPaymentConfirmation(
    telegramUserId: number,
    type: 'energy' | 'plus',
    data: Record<string, unknown>,
  ): Promise<void> {
    try {
      let text: string;

      if (type === 'energy') {
        text =
          `✅ Payment received!\n\n` +
          `⚡ ${data.energy} energy added.\n` +
          `💫 ${data.stars} Stars charged.\n\n` +
          `Go chat now!`;
      } else if (type === 'plus' && data.isRenewal) {
        const expDate = new Date(data.expiresAt as string).toLocaleDateString('en-US', {
          month: 'short', day: 'numeric', year: 'numeric',
        });
        text =
          `✅ ${data.tier} renewed!\n\n` +
          `⚡ ${data.energy} energy credited.\n` +
          `📅 Active until ${expDate}.\n` +
          `💫 ${data.stars} Stars charged.`;
      } else {
        const expDate = new Date(data.expiresAt as string).toLocaleDateString('en-US', {
          month: 'short', day: 'numeric', year: 'numeric',
        });
        text =
          `✅ ${data.tier} active!\n\n` +
          `⚡ ${data.energy} energy credited.\n` +
          `📅 Renews on ${expDate}.\n` +
          `💫 ${data.stars} Stars charged.`;
      }

      await sendMessage(env.TELEGRAM_BOT_TOKEN, {
        chat_id: telegramUserId,
        text,
      });
    } catch (error) {
      // Non-fatal — user might have blocked the bot
      logger.warn({ error, telegramUserId, type }, 'Failed to send payment confirmation');
    }
  }

  // ========================================================================
  // MAIN BOT WEBHOOK SETUP
  // ========================================================================

  /**
   * Set up the main bot's webhook for receiving payment updates.
   * Should be called once during server startup or deployment.
   */
  async setupMainBotWebhook(): Promise<void> {
    const baseUrl = env.WEBHOOK_BASE_URL || env.TELEGRAM_MINI_APP_URL;
    if (!baseUrl) {
      logger.warn('No WEBHOOK_BASE_URL or TELEGRAM_MINI_APP_URL set — skipping main bot webhook setup');
      return;
    }

    const webhookUrl = `${baseUrl.replace(/\/$/, '')}/api/v1/payments/webhook`;
    const secret = mainBotWebhookSecret();

    try {
      await setWebhook(env.TELEGRAM_BOT_TOKEN, {
        url: webhookUrl,
        secret_token: secret,
        allowed_updates: ['message', 'pre_checkout_query'],
      });
      logger.info({ url: webhookUrl }, 'Main bot webhook set for payments');
    } catch (error) {
      logger.error({ error }, 'Failed to set main bot webhook');
    }
  }
}

// ============================================================================
// ERROR CLASS
// ============================================================================

export class PaymentError extends Error {
  constructor(
    message: string,
    public code: string,
    public statusCode: number = 400,
  ) {
    super(message);
    this.name = 'PaymentError';
  }
}

export const paymentService = new PaymentService();
