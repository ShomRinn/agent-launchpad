-- DropForeignKey
ALTER TABLE "creator_earnings" DROP CONSTRAINT "creator_earnings_creator_id_fkey";

-- DropForeignKey
ALTER TABLE "star_transactions" DROP CONSTRAINT "star_transactions_user_id_fkey";

-- AddForeignKey
ALTER TABLE "star_transactions" ADD CONSTRAINT "star_transactions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "creator_earnings" ADD CONSTRAINT "creator_earnings_creator_id_fkey" FOREIGN KEY ("creator_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
