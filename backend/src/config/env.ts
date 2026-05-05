import { z } from 'zod';
import dotenv from 'dotenv';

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

  // TTS
  ELEVENLABS_API_KEY: z.string().optional(),

  // Image Generation
  DALLE_API_KEY: z.string().optional(),
  REPLICATE_API_TOKEN: z.string().optional(),
  IMAGE_GEN_MODEL: z.string().default('black-forest-labs/flux-redux-dev'),
  IMAGE_GEN_MODEL_NSFW: z.string().default('lucataco/realistic-vision-v5.1'),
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

  // Bot Token Encryption (optional, falls back to JWT_SECRET)
  BOT_ENCRYPTION_KEY: z.string().optional(),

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
  STARS_USD_RATE: z.coerce.number().default(0.02), // 1 Star ≈ $0.02
  CREATOR_REVENUE_SHARE: z.coerce.number().default(0.50), // 50% to creator
  MIN_WITHDRAWAL_STARS: z.coerce.number().default(100), // minimum payout

  // Admin
  ADMIN_TELEGRAM_IDS: z.string().default(''), // comma-separated Telegram IDs
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('❌ Invalid environment variables:');
  console.error(parsed.error.format());
  process.exit(1);
}

export const env = parsed.data;

export const isDev = env.NODE_ENV === 'development';
export const isProd = env.NODE_ENV === 'production';
export const isTest = env.NODE_ENV === 'test';
