-- is_adult_enabled was a plain boolean in the profile-update body, so a user
-- switched on adult content with one API call having declared nothing, and
-- nothing read the flag anyway. It now means "the answer they gave", and this
-- column records that they were asked.
--
-- Deliberately no backfill. Access requires both fields, so an existing
-- is_adult_enabled = true with no declaration behind it grants nothing; writing
-- a timestamp for it would fabricate a declaration nobody made.
ALTER TABLE "users" ADD COLUMN "age_declared_at" TIMESTAMP(3);
