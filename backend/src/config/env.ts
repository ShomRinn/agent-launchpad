import { z } from 'zod';
import dotenv from 'dotenv';
import { checkJwtSecret } from './secret-guard.js';

dotenv.config();

const envSchema = z.object({
  // Server
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().default(3001),
  HOST: z.string().default('0.0.0.0'),

  // Database
  DATABASE_URL: z.string().min(1),

  // Redis
  REDIS_URL: z.string().default('redis://localhost:6379'),

  // Telegram
  TELEGRAM_BOT_TOKEN: z.string().min(1),
  TELEGRAM_MINI_APP_URL: z.string().url().optional(),
  TELEGRAM_PAYMENT_PROVIDER_TOKEN: z.string().optional(),

  // JWT
  JWT_SECRET: z.string().min(32),
  JWT_EXPIRES_IN: z.string().default('7d'),

  // LLM - OpenRouter (primary provider for character AI)
  OPENROUTER_API_KEY: z.string().optional(),
  OPENROUTER_MODEL: z.string().default('mistralai/mistral-7b-instruct'),
  OPENROUTER_BASE_URL: z.string().default('https://openrouter.ai/api/v1'),

  // LLM - Custom OpenAI-compatible endpoint (fallback: Ollama, vLLM, etc.)
  CUSTOM_LLM_BASE_URL: z.string().optional(),
  CUSTOM_LLM_API_KEY: z.string().optional(),
  CUSTOM_LLM_MODEL: z.string().optional(),

  // LLM - OpenAI (legacy / optional fallback)
  OPENAI_API_KEY: z.string().optional(),
  OPENAI_MODEL: z.string().default('gpt-4o-mini'),

  // LLM - Anthropic (legacy / optional fallback)
  ANTHROPIC_API_KEY: z.string().optional(),
  ANTHROPIC_MODEL: z.string().default('claude-3-5-sonnet-20241022'),

  // LLM general
  LLM_MAX_CONTEXT_MESSAGES: z.coerce.number().default(20),
  LLM_MAX_OUTPUT_TOKENS: z.coerce.number().default(1024),

  // Stream LLM replies to Telegram via editMessageText. Adds "typing in
  // real time" UX; falls back to single-send for voice / photo flows.
  // Set false to disable instantly if the edit-rate-limit causes issues.
  STREAM_RESPONSES: z.coerce.boolean().default(true),
  // Minimum ms between editMessageText calls. Telegram's documented edit
  // rate-limit policy was loosened in 2026 but ~1 edit/sec/chat is still
  // the safe ceiling.
  STREAM_EDIT_INTERVAL_MS: z.coerce.number().default(1100),

  // TTS
  ELEVENLABS_API_KEY: z.string().optional(),

  // Image Generation
  DALLE_API_KEY: z.string().optional(),
  REPLICATE_API_TOKEN: z.string().optional(),
  IMAGE_GEN_MODEL: z.string().default('black-forest-labs/flux-redux-dev'),
  IMAGE_GEN_MODEL_RESTRICTED: z.string().default('lucataco/realistic-vision-v5.1'),
  // Provider-side safety checker on the 18+ image branch. Defaults to ON.
  // It was hardcoded off, on the exact branch 18+ characters route to.
  // Turning it off is a deliberate, auditable choice — not a default.
  DISABLE_IMAGE_SAFETY_CHECKER: z
    .string()
    .optional()
    .transform((v) => v === 'true')
    .pipe(z.boolean()),

  // Energy cost per action (1⚡ baseline = 1 chat reply). Voice/image are
  // priced proportionally to their real API cost vs chat:
  //   - Chat:  ~$0.0011 → 1⚡
  //   - Voice: ~$0.0341 (×30) → 30⚡
  //   - Image: ~$0.0261 (×24) → 15⚡ (subsidised to drive engagement)
  ENERGY_COST_CHAT: z.coerce.number().default(1),
  ENERGY_COST_VOICE: z.coerce.number().default(30),
  ENERGY_COST_IMAGE_GEN: z.coerce.number().default(15),

  // S3/R2 Storage
  S3_BUCKET: z.string().optional(),
  S3_REGION: z.string().optional(),
  S3_ACCESS_KEY_ID: z.string().optional(),
  S3_SECRET_ACCESS_KEY: z.string().optional(),
  S3_ENDPOINT: z.string().optional(),
  CDN_URL: z.string().optional(),

  // Rate Limiting
  RATE_LIMIT_WINDOW_MS: z.coerce.number().default(60000),
  RATE_LIMIT_MAX_REQUESTS: z.coerce.number().default(100),

  // Logging
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),

  // Bot token encryption. Falls back to JWT_SECRET so existing deployments
  // keep working, but should be its own value — JWT_SECRET is also the JWT
  // signing key and the webhook HMAC key, so one leak loses all three.
  BOT_ENCRYPTION_KEY: z.string().optional(),
  // Set during a key rotation so stored ciphertexts sealed with the old key
  // still decrypt. See utils/encryption.ts.
  BOT_ENCRYPTION_KEY_PREVIOUS: z.string().optional(),

  // HMAC key for the Telegram webhook secrets. Falls back to JWT_SECRET.
  // Changing it invalidates every registered webhook until they are
  // re-registered — run scripts/fix-webhooks.cjs after rotating.
  WEBHOOK_HMAC_KEY: z.string().optional(),

  // Webhook base URL for bot registration (optional, falls back to TELEGRAM_MINI_APP_URL)
  WEBHOOK_BASE_URL: z.string().optional(),

  // Fragment (Payouts)
  FRAGMENT_API_KEY: z.string().optional(),

  // Cost Tracking
  COST_PER_1K_INPUT_TOKENS: z.coerce.number().default(0.00015),
  COST_PER_1K_OUTPUT_TOKENS: z.coerce.number().default(0.0006),
  COST_PER_TTS_CHARACTER: z.coerce.number().default(0.00003),
  COST_PER_IMAGE_GENERATION: z.coerce.number().default(0.04),
  INFRASTRUCTURE_COST_PER_MESSAGE: z.coerce.number().default(0.0001),

  // Revenue
  STARS_USD_RATE: z.coerce.number().default(0.02), // 1 Star ≈ $0.02 (user-side)
  // Stars value to the platform after Telegram's Stars-to-USD conversion
  // (Apple/Google cut + Fragment fees). Used to convert per-message creator
  // earnings from USD into Stars for storage and payout.
  PLATFORM_STARS_USD_RATE: z.coerce.number().default(0.013),
  // Energy granted per Star. Matches the 5⚡/⭐ rate used in payment.service.ts.
  ENERGY_PER_STAR: z.coerce.number().default(5),
  // Telegram Affiliate Programs referral share (% of dev revenue paid to referrer).
  // Platform pays this out of its own cut, not the bot owner's.
  REFERRAL_SHARE_RATE: z.coerce.number().default(0.20),
  CREATOR_REVENUE_SHARE: z.coerce.number().default(0.50), // 50% to creator
  // Minimum withdrawal amount in Stars. Spam guard — payouts cost the
  // platform admin time and an API call to Fragment, so we don't want a
  // creator firing one-Star withdrawals. 250⭐ ≈ $3.25 to the creator.
  MIN_WITHDRAWAL_STARS: z.coerce.number().default(250),

  // Admin
  ADMIN_TELEGRAM_IDS: z.string().default(''), // comma-separated Telegram IDs

  // Moderation.
  //
  // Nothing ever assigned IN_REVIEW at runtime — publishing went straight
  // DRAFT -> PUBLISHED — so the admin moderation queue was empty by
  // construction, not because everything was clean.
  //
  // Off by default: turning it on stops creators self-publishing, which is a
  // product decision, not a default to impose.
  REQUIRE_CHARACTER_REVIEW: z
    .string()
    .optional()
    .transform((v) => v === 'true')
    .pipe(z.boolean()),

  // Reports needed before a published character is pulled into the queue
  // automatically. This is what fills the queue when review is optional.
  REPORTS_BEFORE_REVIEW: z.coerce.number().int().positive().default(3),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('❌ Invalid environment variables:');
  console.error(parsed.error.format());
  process.exit(1);
}

export const env = parsed.data;

// JWT_SECRET is also the bot-token KEK and both webhook HMAC keys. Refusing a
// published placeholder at boot is louder — and earlier — than discovering it
// after tokens have been signed with it.
const secretProblem = checkJwtSecret(env.JWT_SECRET);
if (secretProblem) {
  console.error(`❌ Refusing to start: ${secretProblem.reason}`);
  process.exit(1);
}

export const isDev = env.NODE_ENV === 'development';
export const isProd = env.NODE_ENV === 'production';
export const isTest = env.NODE_ENV === 'test';
