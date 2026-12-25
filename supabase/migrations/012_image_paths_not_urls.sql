-- 012: Store storage paths instead of public URLs
--
-- Prepares for a private bucket. habit_whys.image_url and profiles.avatar_url held
-- permanent public URLs from getPublicUrl(). Signed URLs expire, so they cannot be
-- stored - the database has to hold the object path and the client signs it on read.
--
-- The columns are renamed to match what they now hold. Normally this would be too
-- invasive to be worth it, but the project is pre-production with a single user and
-- test images only, so the usual objection does not apply, and leaving a column
-- called image_url holding a path would mislead every future reader.
--
-- The UPDATEs convert any existing value from a full public URL to the bare path by
-- stripping everything up to and including the bucket name. They are no-ops once
-- converted, because the LIKE no longer matches.
--
-- Those converted paths are the OLD layout ({habitId}/... and avatars/...), not the
-- uid-prefixed layout new uploads use. That is expected: they still sign and display
-- while the bucket is public, which is what lets this step be verified before
-- anything goes private. The old objects get cleared in the cleanup step.
--
-- Guarded with DO blocks because Postgres has no ALTER TABLE ... RENAME COLUMN
-- IF EXISTS, and this needs to be safe to re-run.

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'habit_whys' AND column_name = 'image_url'
  ) THEN
    ALTER TABLE habit_whys RENAME COLUMN image_url TO image_path;
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'avatar_url'
  ) THEN
    ALTER TABLE profiles RENAME COLUMN avatar_url TO avatar_path;
  END IF;
END $$;

UPDATE habit_whys
   SET image_path = regexp_replace(image_path, '^.*/object/public/why-images/', '')
 WHERE image_path LIKE '%/object/public/why-images/%';

UPDATE profiles
   SET avatar_path = regexp_replace(avatar_path, '^.*/object/public/why-images/', '')
 WHERE avatar_path LIKE '%/object/public/why-images/%';
