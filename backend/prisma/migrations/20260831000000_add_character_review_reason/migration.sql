-- IN_REVIEW could not say why a character was in review, so dismissing the
-- reports that put it there could not safely put it back: the same status also
-- covers a character submitted for review that has never been live, and one an
-- operator took down. Additive and nullable, with no backfill — every existing
-- IN_REVIEW row reads NULL and is never restored automatically.
CREATE TYPE "ReviewReason" AS ENUM ('PUBLISH_REVIEW', 'REPORT_THRESHOLD', 'OPERATOR_SUSPENSION');

ALTER TABLE "characters" ADD COLUMN "review_reason" "ReviewReason";
