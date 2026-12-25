-- 007: Reconcile storage with the live project
--
-- Backfills schema drift. 003 created `why-images` as PRIVATE with three policies
-- that all require the first path segment to equal auth.uid(). The live bucket is
-- PUBLIC and has two additional hand-added policies. Confirmed 2026-12-25.
--
-- Why the drift exists: neither upload path in the app produces a uid-prefixed
-- path, so none of 003's policies ever match.
--   - why images go to {habitId}/{timestamp}.jpg      (src/stores/whyStore.ts)
--   - avatars go to avatars/{userId}_{timestamp}.jpg  (app/edit-profile.tsx)
-- Both call getPublicUrl(), which only yields a usable URL from a public bucket.
-- The two policies below are what actually make uploads and reads work today.
--
-- This migration captures live as it is. It does NOT drop 003's three policies,
-- which remain live but are dead weight - they can never match an app-generated
-- path. Removing them is a behaviour change, so it is left for a decision.
--
-- KNOWN CONSEQUENCES, deliberately preserved here rather than silently fixed:
--
--   * The bucket is public and "Anyone can view why images" grants SELECT to the
--     `public` role with no ownership check, so any why image is readable by
--     anyone holding the URL, unauthenticated. These are personal photos. The
--     technical spec asked for a private bucket with user-scoped access.
--   * "Users can upload why images" only checks bucket_id, so any authenticated
--     user can write to any path in the bucket, including another user's prefix.
--   * The only DELETE policy is 003's uid-prefixed one, which never matches an
--     app path, so no image can ever be deleted - orphaned files from deleted
--     habits and accounts cannot be cleaned up through the client at all.
--
-- Fixing those means changing how images are served (signed URLs instead of
-- getPublicUrl), which is a code change, not a migration. Flagged, not done.

-- 003 created this private; live is public.
UPDATE storage.buckets SET public = TRUE WHERE id = 'why-images';

-- Postgres has no CREATE POLICY IF NOT EXISTS, so drop-then-create keeps this
-- migration safe to re-run and safe to apply to the live project.

DROP POLICY IF EXISTS "Anyone can view why images" ON storage.objects;
CREATE POLICY "Anyone can view why images"
  ON storage.objects FOR SELECT
  TO public
  USING (bucket_id = 'why-images');

DROP POLICY IF EXISTS "Users can upload why images" ON storage.objects;
CREATE POLICY "Users can upload why images"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (bucket_id = 'why-images');
