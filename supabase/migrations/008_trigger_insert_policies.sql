-- 008: Insert policies that let handle_new_user() bootstrap a new user
--
-- Backfills schema drift. These two policies exist live but appear in no
-- migration; 002 gives profiles only SELECT and UPDATE, and unified_streaks only
-- SELECT and UPDATE. Confirmed 2026-12-25.
--
-- Without them, signup can fail to create the profile and streak rows, which
-- leaves a user who can authenticate but has no profile - every screen then reads
-- null. Captured as live has them.
--
-- NOTE: `WITH CHECK (true)` is permissive. It lets any authenticated caller insert
-- a profiles or unified_streaks row for an arbitrary id, not just their own. The
-- primary keys limit the damage (a row for an existing user cannot be duplicated),
-- but this is wider than it needs to be. A tighter version would be
-- `WITH CHECK (id = auth.uid())` / `WITH CHECK (user_id = auth.uid())`, which the
-- SECURITY DEFINER trigger would still satisfy. Not changed here, because that is
-- a live behaviour change and signup is the one flow you cannot afford to break
-- untested.

DROP POLICY IF EXISTS "Allow trigger to create profile" ON profiles;
CREATE POLICY "Allow trigger to create profile"
  ON profiles FOR INSERT
  WITH CHECK (true);

DROP POLICY IF EXISTS "Allow trigger to create streak" ON unified_streaks;
CREATE POLICY "Allow trigger to create streak"
  ON unified_streaks FOR INSERT
  WITH CHECK (true);
