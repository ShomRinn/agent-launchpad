-- CreateEnum
CREATE TYPE "CharacterStatus" AS ENUM ('DRAFT', 'IN_REVIEW', 'PUBLISHED', 'PAUSED', 'REJECTED', 'DELETED');

-- CreateEnum
CREATE TYPE "AccessLevel" AS ENUM ('FREE', 'PLUS_ONLY');

-- CreateEnum
CREATE TYPE "Visibility" AS ENUM ('PUBLIC', 'UNLISTED', 'PRIVATE');

-- CreateEnum
CREATE TYPE "TransactionType" AS ENUM ('ENERGY_PURCHASE', 'PLUS_SUBSCRIPTION', 'TIP', 'CREATOR_PAYOUT', 'REFUND');

-- CreateEnum
CREATE TYPE "TransactionStatus" AS ENUM ('PENDING', 'COMPLETED', 'FAILED', 'REFUNDED');

-- CreateEnum
CREATE TYPE "MessageType" AS ENUM ('TEXT', 'VOICE', 'PHOTO', 'COMMAND');

-- CreateEnum
CREATE TYPE "BotStatus" AS ENUM ('STARTING', 'ONLINE', 'OFFLINE', 'ERROR', 'MAINTENANCE');

-- CreateEnum
CREATE TYPE "Genre" AS ENUM ('ROMANCE', 'ADVENTURE', 'COMEDY', 'DRAMA', 'FANTASY', 'SCI_FI', 'HORROR', 'MYSTERY', 'EDUCATIONAL', 'OTHER');

-- CreateTable
CREATE TABLE "users" (
    "id" TEXT NOT NULL,
    "telegram_id" BIGINT NOT NULL,
    "username" TEXT,
    "first_name" TEXT NOT NULL,
    "last_name" TEXT,
    "avatar_url" TEXT,
    "language_code" TEXT NOT NULL DEFAULT 'en',
    "is_plus" BOOLEAN NOT NULL DEFAULT false,
    "plus_expires_at" TIMESTAMP(3),
    "daily_energy_used" INTEGER NOT NULL DEFAULT 0,
    "energy_reset_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "bonus_energy" INTEGER NOT NULL DEFAULT 0,
    "is_creator" BOOLEAN NOT NULL DEFAULT false,
    "creator_verified" BOOLEAN NOT NULL DEFAULT false,
    "creator_bio" TEXT,
    "is_adult_enabled" BOOLEAN NOT NULL DEFAULT false,
    "is_banned" BOOLEAN NOT NULL DEFAULT false,
    "ban_reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "last_active_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "characters" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "tagline" VARCHAR(150) NOT NULL,
    "description" TEXT,
    "avatar_url" TEXT,
    "gradient_index" INTEGER NOT NULL DEFAULT 0,
    "creator_id" TEXT NOT NULL,
    "bot_token" TEXT,
    "bot_username" TEXT,
    "bot_id" BIGINT,
    "system_prompt" TEXT NOT NULL,
    "welcome_message" TEXT NOT NULL,
    "creativity" DOUBLE PRECISION NOT NULL DEFAULT 0.7,
    "personality_tags" TEXT[],
    "genres" "Genre"[],
    "languages" TEXT[] DEFAULT ARRAY['en']::TEXT[],
    "is_adult" BOOLEAN NOT NULL DEFAULT false,
    "topics_to_avoid" TEXT[],
    "has_voice" BOOLEAN NOT NULL DEFAULT false,
    "voice_style" TEXT,
    "has_photo" BOOLEAN NOT NULL DEFAULT false,
    "art_style" TEXT,
    "access_level" "AccessLevel" NOT NULL DEFAULT 'FREE',
    "visibility" "Visibility" NOT NULL DEFAULT 'PUBLIC',
    "status" "CharacterStatus" NOT NULL DEFAULT 'DRAFT',
    "total_messages" INTEGER NOT NULL DEFAULT 0,
    "total_users" INTEGER NOT NULL DEFAULT 0,
    "total_favorites" INTEGER NOT NULL DEFAULT 0,
    "total_revenue" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "avg_rating" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "review_count" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "published_at" TIMESTAMP(3),
    "last_active_at" TIMESTAMP(3),

    CONSTRAINT "characters_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_character_energy" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "character_id" TEXT NOT NULL,
    "balance" INTEGER NOT NULL DEFAULT 0,
    "total_purchased" INTEGER NOT NULL DEFAULT 0,
    "total_used" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "user_character_energy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "star_transactions" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "telegram_payment_id" TEXT,
    "invoice_payload" TEXT,
    "type" "TransactionType" NOT NULL,
    "status" "TransactionStatus" NOT NULL DEFAULT 'PENDING',
    "stars_amount" INTEGER NOT NULL,
    "energy_amount" INTEGER,
    "character_id" TEXT,
    "ai_cost" DECIMAL(10,6),
    "infra_cost" DECIMAL(10,6),
    "metadata" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "completed_at" TIMESTAMP(3),

    CONSTRAINT "star_transactions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "creator_earnings" (
    "id" TEXT NOT NULL,
    "creator_id" TEXT NOT NULL,
    "character_id" TEXT NOT NULL,
    "period_start" TIMESTAMP(3) NOT NULL,
    "period_end" TIMESTAMP(3) NOT NULL,
    "gross_revenue" DECIMAL(12,2) NOT NULL,
    "ai_costs" DECIMAL(12,2) NOT NULL,
    "infra_costs" DECIMAL(12,2) NOT NULL,
    "net_revenue" DECIMAL(12,2) NOT NULL,
    "creator_share" DECIMAL(12,2) NOT NULL,
    "platform_share" DECIMAL(12,2) NOT NULL,
    "message_count" INTEGER NOT NULL,
    "unique_users" INTEGER NOT NULL,
    "is_paid_out" BOOLEAN NOT NULL DEFAULT false,
    "paid_out_at" TIMESTAMP(3),
    "payout_tx_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "creator_earnings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "messages" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "character_id" TEXT NOT NULL,
    "type" "MessageType" NOT NULL DEFAULT 'TEXT',
    "is_from_user" BOOLEAN NOT NULL,
    "input_tokens" INTEGER,
    "output_tokens" INTEGER,
    "ai_cost" DECIMAL(10,6),
    "tts_cost" DECIMAL(10,6),
    "image_cost" DECIMAL(10,6),
    "response_time_ms" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reviews" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "character_id" TEXT NOT NULL,
    "rating" INTEGER NOT NULL,
    "text" TEXT,
    "helpful_count" INTEGER NOT NULL DEFAULT 0,
    "report_count" INTEGER NOT NULL DEFAULT 0,
    "is_hidden" BOOLEAN NOT NULL DEFAULT false,
    "hidden_reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "reviews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "review_votes" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "review_id" TEXT NOT NULL,
    "is_helpful" BOOLEAN NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "review_votes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "favorites" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "character_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "favorites_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bot_instances" (
    "id" TEXT NOT NULL,
    "character_id" TEXT NOT NULL,
    "status" "BotStatus" NOT NULL DEFAULT 'OFFLINE',
    "last_heartbeat" TIMESTAMP(3),
    "process_id" TEXT,
    "host_node" TEXT,
    "uptime_seconds" INTEGER NOT NULL DEFAULT 0,
    "total_restarts" INTEGER NOT NULL DEFAULT 0,
    "last_error" TEXT,
    "last_error_at" TIMESTAMP(3),
    "active_users" INTEGER NOT NULL DEFAULT 0,
    "messages_per_min" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "avg_response_ms" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "started_at" TIMESTAMP(3),

    CONSTRAINT "bot_instances_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "character_analytics_daily" (
    "id" TEXT NOT NULL,
    "character_id" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "message_count" INTEGER NOT NULL DEFAULT 0,
    "unique_users" INTEGER NOT NULL DEFAULT 0,
    "new_users" INTEGER NOT NULL DEFAULT 0,
    "avg_session_mins" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "revenue" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "energy_sold" INTEGER NOT NULL DEFAULT 0,
    "tips" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "ai_costs" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "infra_costs" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "new_reviews" INTEGER NOT NULL DEFAULT 0,
    "avg_rating_today" DOUBLE PRECISION,
    "favorites_added" INTEGER NOT NULL DEFAULT 0,
    "favorites_removed" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "character_analytics_daily_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "system_config" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "description" TEXT,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "system_config_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" TEXT NOT NULL,
    "user_id" TEXT,
    "action" TEXT NOT NULL,
    "entity_type" TEXT NOT NULL,
    "entity_id" TEXT,
    "old_value" JSONB,
    "new_value" JSONB,
    "ip_address" TEXT,
    "user_agent" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_telegram_id_key" ON "users"("telegram_id");

-- CreateIndex
CREATE INDEX "users_telegram_id_idx" ON "users"("telegram_id");

-- CreateIndex
CREATE INDEX "users_username_idx" ON "users"("username");

-- CreateIndex
CREATE INDEX "users_is_creator_idx" ON "users"("is_creator");

-- CreateIndex
CREATE INDEX "users_created_at_idx" ON "users"("created_at");

-- CreateIndex
CREATE UNIQUE INDEX "characters_bot_username_key" ON "characters"("bot_username");

-- CreateIndex
CREATE UNIQUE INDEX "characters_bot_id_key" ON "characters"("bot_id");

-- CreateIndex
CREATE INDEX "characters_creator_id_idx" ON "characters"("creator_id");

-- CreateIndex
CREATE INDEX "characters_status_idx" ON "characters"("status");

-- CreateIndex
CREATE INDEX "characters_visibility_idx" ON "characters"("visibility");

-- CreateIndex
CREATE INDEX "characters_access_level_idx" ON "characters"("access_level");

-- CreateIndex
CREATE INDEX "characters_is_adult_idx" ON "characters"("is_adult");

-- CreateIndex
CREATE INDEX "characters_avg_rating_idx" ON "characters"("avg_rating");

-- CreateIndex
CREATE INDEX "characters_total_messages_idx" ON "characters"("total_messages");

-- CreateIndex
CREATE INDEX "characters_created_at_idx" ON "characters"("created_at");

-- CreateIndex
CREATE INDEX "characters_published_at_idx" ON "characters"("published_at");

-- CreateIndex
CREATE INDEX "characters_genres_idx" ON "characters"("genres");

-- CreateIndex
CREATE UNIQUE INDEX "characters_creator_id_name_key" ON "characters"("creator_id", "name");

-- CreateIndex
CREATE INDEX "user_character_energy_user_id_idx" ON "user_character_energy"("user_id");

-- CreateIndex
CREATE INDEX "user_character_energy_character_id_idx" ON "user_character_energy"("character_id");

-- CreateIndex
CREATE UNIQUE INDEX "user_character_energy_user_id_character_id_key" ON "user_character_energy"("user_id", "character_id");

-- CreateIndex
CREATE UNIQUE INDEX "star_transactions_telegram_payment_id_key" ON "star_transactions"("telegram_payment_id");

-- CreateIndex
CREATE INDEX "star_transactions_user_id_idx" ON "star_transactions"("user_id");

-- CreateIndex
CREATE INDEX "star_transactions_type_idx" ON "star_transactions"("type");

-- CreateIndex
CREATE INDEX "star_transactions_status_idx" ON "star_transactions"("status");

-- CreateIndex
CREATE INDEX "star_transactions_character_id_idx" ON "star_transactions"("character_id");

-- CreateIndex
CREATE INDEX "star_transactions_created_at_idx" ON "star_transactions"("created_at");

-- CreateIndex
CREATE INDEX "creator_earnings_creator_id_idx" ON "creator_earnings"("creator_id");

-- CreateIndex
CREATE INDEX "creator_earnings_character_id_idx" ON "creator_earnings"("character_id");

-- CreateIndex
CREATE INDEX "creator_earnings_is_paid_out_idx" ON "creator_earnings"("is_paid_out");

-- CreateIndex
CREATE INDEX "creator_earnings_period_start_idx" ON "creator_earnings"("period_start");

-- CreateIndex
CREATE UNIQUE INDEX "creator_earnings_character_id_period_start_period_end_key" ON "creator_earnings"("character_id", "period_start", "period_end");

-- CreateIndex
CREATE INDEX "messages_user_id_idx" ON "messages"("user_id");

-- CreateIndex
CREATE INDEX "messages_character_id_idx" ON "messages"("character_id");

-- CreateIndex
CREATE INDEX "messages_created_at_idx" ON "messages"("created_at");

-- CreateIndex
CREATE INDEX "messages_type_idx" ON "messages"("type");

-- CreateIndex
CREATE INDEX "messages_character_id_created_at_idx" ON "messages"("character_id", "created_at");

-- CreateIndex
CREATE INDEX "reviews_character_id_idx" ON "reviews"("character_id");

-- CreateIndex
CREATE INDEX "reviews_rating_idx" ON "reviews"("rating");

-- CreateIndex
CREATE INDEX "reviews_created_at_idx" ON "reviews"("created_at");

-- CreateIndex
CREATE INDEX "reviews_helpful_count_idx" ON "reviews"("helpful_count");

-- CreateIndex
CREATE UNIQUE INDEX "reviews_user_id_character_id_key" ON "reviews"("user_id", "character_id");

-- CreateIndex
CREATE INDEX "review_votes_review_id_idx" ON "review_votes"("review_id");

-- CreateIndex
CREATE UNIQUE INDEX "review_votes_user_id_review_id_key" ON "review_votes"("user_id", "review_id");

-- CreateIndex
CREATE INDEX "favorites_user_id_idx" ON "favorites"("user_id");

-- CreateIndex
CREATE INDEX "favorites_character_id_idx" ON "favorites"("character_id");

-- CreateIndex
CREATE UNIQUE INDEX "favorites_user_id_character_id_key" ON "favorites"("user_id", "character_id");

-- CreateIndex
CREATE UNIQUE INDEX "bot_instances_character_id_key" ON "bot_instances"("character_id");

-- CreateIndex
CREATE INDEX "bot_instances_status_idx" ON "bot_instances"("status");

-- CreateIndex
CREATE INDEX "bot_instances_last_heartbeat_idx" ON "bot_instances"("last_heartbeat");

-- CreateIndex
CREATE INDEX "character_analytics_daily_character_id_idx" ON "character_analytics_daily"("character_id");

-- CreateIndex
CREATE INDEX "character_analytics_daily_date_idx" ON "character_analytics_daily"("date");

-- CreateIndex
CREATE UNIQUE INDEX "character_analytics_daily_character_id_date_key" ON "character_analytics_daily"("character_id", "date");

-- CreateIndex
CREATE UNIQUE INDEX "system_config_key_key" ON "system_config"("key");

-- CreateIndex
CREATE INDEX "audit_logs_user_id_idx" ON "audit_logs"("user_id");

-- CreateIndex
CREATE INDEX "audit_logs_action_idx" ON "audit_logs"("action");

-- CreateIndex
CREATE INDEX "audit_logs_entity_type_idx" ON "audit_logs"("entity_type");

-- CreateIndex
CREATE INDEX "audit_logs_created_at_idx" ON "audit_logs"("created_at");

-- AddForeignKey
ALTER TABLE "characters" ADD CONSTRAINT "characters_creator_id_fkey" FOREIGN KEY ("creator_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_character_energy" ADD CONSTRAINT "user_character_energy_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_character_energy" ADD CONSTRAINT "user_character_energy_character_id_fkey" FOREIGN KEY ("character_id") REFERENCES "characters"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "star_transactions" ADD CONSTRAINT "star_transactions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "creator_earnings" ADD CONSTRAINT "creator_earnings_creator_id_fkey" FOREIGN KEY ("creator_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "creator_earnings" ADD CONSTRAINT "creator_earnings_character_id_fkey" FOREIGN KEY ("character_id") REFERENCES "characters"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "messages" ADD CONSTRAINT "messages_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "messages" ADD CONSTRAINT "messages_character_id_fkey" FOREIGN KEY ("character_id") REFERENCES "characters"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_character_id_fkey" FOREIGN KEY ("character_id") REFERENCES "characters"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "review_votes" ADD CONSTRAINT "review_votes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "review_votes" ADD CONSTRAINT "review_votes_review_id_fkey" FOREIGN KEY ("review_id") REFERENCES "reviews"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "favorites" ADD CONSTRAINT "favorites_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "favorites" ADD CONSTRAINT "favorites_character_id_fkey" FOREIGN KEY ("character_id") REFERENCES "characters"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bot_instances" ADD CONSTRAINT "bot_instances_character_id_fkey" FOREIGN KEY ("character_id") REFERENCES "characters"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "character_analytics_daily" ADD CONSTRAINT "character_analytics_daily_character_id_fkey" FOREIGN KEY ("character_id") REFERENCES "characters"("id") ON DELETE CASCADE ON UPDATE CASCADE;
