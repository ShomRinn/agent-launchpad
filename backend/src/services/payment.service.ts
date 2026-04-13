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
import crypto from 'crypto';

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
  label: string;
  description: string;
  starsPrice: number;
  periodSeconds: number;
}

export type Product = EnergyProduct | SubscriptionProduct;

/**
 * Energy packs available for purchase.
 * Each pack targets a specific character.
 */
const ENERGY_PRODUCTS: EnergyProduct[] = [
  {
    id: 'energy_20',
    type: 'energy',
    label: '20 Messages',
    description: '20 messages to chat with this character',
    starsPrice: 10,
    energyAmount: 20,
    bonusPercent: 0,
  },
  {
    id: 'energy_50',
    type: 'energy',
    label: '50 Messages',
    description: '50 messages — 25% more value',
    starsPrice: 20,
    energyAmount: 50,
    bonusPercent: 25,
  },
  {
    id: 'energy_150',
    type: 'energy',
    label: '150 Messages',
    description: '150 messages — best value!',
    starsPrice: 50,
    energyAmount: 150,
    bonusPercent: 50,
  },
];

const PLUS_SUBSCRIPTION: SubscriptionProduct = {
  id: 'plus_monthly',
  type: 'subscription',
  label: 'Plus Monthly',
  description: 'Plus subscription: 50 daily messages, voice replies, photo generation',
  starsPrice: 75,
  periodSeconds: 2592000, // 30 days
};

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

  getSubscriptionProduct(): SubscriptionProduct {
    return PLUS_SUBSCRIPTION;
  }

  getAllProducts(): Product[] {
    return [...ENERGY_PRODUCTS, PLUS_SUBSCRIPTION];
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
      return this.createPlusInvoice(userId);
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
   * Create an invoice link for a Plus subscription.
   */
  async createPlusInvoice(
    userId: string,
  ): Promise<{ invoiceLink: string; transactionId: string; expiresAt: string }> {
    const product = PLUS_SUBSCRIPTION;

    // Check if user already has active Plus
    const user = await userService.getUserById(userId);
    if (user?.isPlus && user.plusExpiresAt && user.plusExpiresAt > new Date()) {
      throw new PaymentError(
        'You already have an active Plus subscription',
        'ALREADY_SUBSCRIBED',
      );
    }

    await this.expireStalePendingTransactions(userId);

    const expiresAt = new Date(Date.now() + PaymentService.INVOICE_TTL_MS);

    // Create pending transaction
    const transaction = await prisma.starTransaction.create({
      data: {
        userId,
        type: 'PLUS_SUBSCRIPTION',
        status: 'PENDING',
        starsAmount: product.starsPrice,
        invoicePayload: this.buildPayload('plus', { userId }),
        metadata: { expiresAt: expiresAt.toISOString() },
      },
    });

    // Create subscription invoice — clean up on failure
    let invoiceLink: string;
    try {
      invoiceLink = await createInvoiceLink(env.TELEGRAM_BOT_TOKEN, {
        title: product.label,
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

    logger.info({ userId, transactionId: transaction.id }, 'Plus invoice created');

    return { invoiceLink, transactionId: transaction.id, expiresAt: expiresAt.toISOString() };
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
        if (parsed.type === 'plus') {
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
    } else if (parsed.type === 'plus') {
      await this.processSubscriptionPayment(user.id, telegramUserId, chargeId, payment);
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

    await prisma.starTransaction.updateMany({
      where: { telegramPaymentId: chargeId },
      data: {
        status: 'REFUNDED',
        updatedAt: new Date(),
      },
    });

    // Note: we don't claw back energy — that's a business decision.
    // For subscriptions, the next renewal will just not happen.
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
            `⏰ Your Plus subscription expires on ${expDate}.\n\n` +
            `If auto-renewal is on, you're all set! Otherwise, renew to keep your 50 daily messages and Plus perks.`,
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

    // Upsert the transaction (may already exist as PENDING)
    await prisma.starTransaction.upsert({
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

    // Credit the energy — per-character if characterId provided, otherwise global bonus
    if (characterId) {
      await energyService.addCharacterEnergy(
        userId,
        characterId,
        product.energyAmount,
        chargeId,
      );

      // Update character revenue stats
      await prisma.character.update({
        where: { id: characterId },
        data: { totalRevenue: { increment: payment.total_amount } },
      }).catch((err) => logger.error({ err, characterId }, 'Failed to update character revenue'));

      // Track payment event in analytics
      analyticsService.trackPaymentEvent(characterId, userId, 'energy', payment.total_amount).catch(() => {});
    } else {
      await energyService.addBonusEnergy(userId, product.energyAmount);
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
  ): Promise<void> {
    const expiresAt = payment.subscription_expiration_date
      ? new Date(payment.subscription_expiration_date * 1000)
      : new Date(Date.now() + 30 * 24 * 60 * 60 * 1000); // 30 days from now

    // Record the transaction
    await prisma.starTransaction.upsert({
      where: { telegramPaymentId: chargeId },
      create: {
        userId,
        telegramPaymentId: chargeId,
        invoicePayload: payment.invoice_payload,
        type: 'PLUS_SUBSCRIPTION',
        status: 'COMPLETED',
        starsAmount: payment.total_amount,
        completedAt: new Date(),
        metadata: {
          isRecurring: payment.is_recurring ?? false,
          isFirstRecurring: payment.is_first_recurring ?? false,
          expiresAt: expiresAt.toISOString(),
        },
      },
      update: {
        telegramPaymentId: chargeId,
        status: 'COMPLETED',
        completedAt: new Date(),
        metadata: {
          isRecurring: payment.is_recurring ?? false,
          isFirstRecurring: payment.is_first_recurring ?? false,
          expiresAt: expiresAt.toISOString(),
        },
      },
    });

    // Activate Plus
    await prisma.user.update({
      where: { id: userId },
      data: {
        isPlus: true,
        plusExpiresAt: expiresAt,
      },
    });

    // Track subscription payment in analytics (no specific character)
    analyticsService.trackPaymentEvent('platform', userId, 'subscription', payment.total_amount).catch(() => {});

    const label = payment.is_first_recurring
      ? 'Plus subscription activated'
      : payment.is_recurring
        ? 'Plus subscription renewed'
        : 'Plus subscription activated (one-time)';

    // Send confirmation to user
    await this.sendPaymentConfirmation(telegramUserId, 'plus', {
      stars: payment.total_amount,
      expiresAt: expiresAt.toISOString(),
      isRenewal: !!payment.is_recurring && !payment.is_first_recurring,
    });

    logger.info(
      { userId, telegramUserId, chargeId, expiresAt: expiresAt.toISOString() },
      label,
    );
  }

  // ========================================================================
  // INVOICE EXPIRATION
  // ========================================================================

  /**
   * Mark old PENDING transactions as FAILED so they don't accumulate.
   */
  private async expireStalePendingTransactions(userId: string): Promise<void> {
    const cutoff = new Date(Date.now() - PaymentService.INVOICE_TTL_MS);
    const { count } = await prisma.starTransaction.updateMany({
      where: {
        userId,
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
          `⚡ ${data.energy} messages added for ${data.characterName}.\n` +
          `💫 ${data.stars} Stars charged.\n\n` +
          `Go chat now!`;
      } else if (type === 'plus' && data.isRenewal) {
        const expDate = new Date(data.expiresAt as string).toLocaleDateString('en-US', {
          month: 'short', day: 'numeric', year: 'numeric',
        });
        text =
          `✅ Plus renewed!\n\n` +
          `⭐ Your Plus subscription has been renewed.\n` +
          `📅 Active until ${expDate}.\n` +
          `💫 ${data.stars} Stars charged.`;
      } else {
        const expDate = new Date(data.expiresAt as string).toLocaleDateString('en-US', {
          month: 'short', day: 'numeric', year: 'numeric',
        });
        text =
          `✅ Welcome to Plus!\n\n` +
          `⭐ Your Plus subscription is now active.\n` +
          `📅 Active until ${expDate}.\n` +
          `💫 ${data.stars} Stars charged.\n\n` +
          `You now get 50 daily messages, voice replies, and more!`;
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
    const secret = crypto
      .createHmac('sha256', env.JWT_SECRET)
      .update('main-bot-webhook')
      .digest('hex')
      .slice(0, 64);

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
