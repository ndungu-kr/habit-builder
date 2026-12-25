-- 013: Make why-images private and drop the permissive policies
--
-- This is the migration that actually closes the privacy hole. Until now the bucket
-- was public and "Anyone can view why images" granted SELECT to the `public` role
-- checking only bucket_id, so every why image was readable by anyone holding the URL,
-- unauthenticated. The technical spec section 7.1 always asked for the opposite:
-- "The why images are personal and private."
--
-- Supabase's own wording on public buckets: "A public bucket exposes every file it
-- holds to anyone who has the file's path, whatever policies you write." So the
-- bucket flag has to change; policies alone could not have fixed this.
--
-- Note what is NOT here: no new policies. 003 already wrote the right three - INSERT,
-- SELECT and DELETE, each requiring (storage.foldername(name))[1] = auth.uid()::text.
-- They were simply dead, because no app path started with the user id. Migration 012
-- and its code change fixed the path layout, so 003's policies start working the
-- moment the two permissive ones below are out of the way. The original design was
-- correct; only the paths were wrong.
--
-- Policies left in place, all from 003:
--   "Users can upload own images"  INSERT  foldername[1] = auth.uid()
--   "Users can view own images"    SELECT  foldername[1] = auth.uid()
--   "Users can delete own images"  DELETE  foldername[1] = auth.uid()
--
-- SELECT matters more than it looks: Supabase checks policies when a signed URL is
-- CREATED, so without it createSignedUrl() fails and no image renders at all.
--
-- DELETE now matches real paths for the first time, so orphaned images from deleted
-- habits and accounts finally become removable via storage.remove(). Nothing calls it
-- yet - that is a separate piece of work.
--
-- EXPECTED CONSEQUENCE: any object still at an old path ({habitId}/... or
-- avatars/...) becomes unreadable, because it does not start with a user id. Those
-- images stop rendering. This migration deliberately does not delete any row or file -
-- see the cleanup step, which is a manual decision rather than an automatic one.
--
-- Both statements are safe to re-run.

UPDATE storage.buckets SET public = FALSE WHERE id = 'why-images';

-- Readable by anyone with the URL, no auth. This was the hole.
DROP POLICY IF EXISTS "Anyone can view why images" ON storage.objects;

-- Checked only bucket_id, so any authenticated user could write to any path in the
-- bucket, including inside another user's folder.
DROP POLICY IF EXISTS "Users can upload why images" ON storage.objects;
