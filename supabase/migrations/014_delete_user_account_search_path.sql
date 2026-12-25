-- 014: Pin search_path on delete_user_account()
--
-- 006 captured this function verbatim from live, including the fact that it has no
-- `SET search_path`. This migration is the forward change that adds one, bringing it
-- in line with handle_new_user() (see 009), which already pins it.
--
-- Why it matters here rather than being a lint nag. Confirmed by inspection on
-- 2026-12-25: the function is SECURITY DEFINER and owned by `postgres`, and `postgres`
-- holds bypassrls. Its body referenced ten tables unqualified, so a caller able to
-- influence search_path and shadow a single table - `habits` would do - would turn
--
--   DELETE FROM completions WHERE habit_id IN (SELECT id FROM habits WHERE user_id = ...)
--
-- into a delete driven by an attacker-supplied id list, executed with postgres
-- privileges against the real completions table. That is other users' data.
--
-- Exploitability was low: `authenticated` has no CREATE on the database, and PostgREST
-- sets search_path per request rather than letting a client choose it. But the fix is
-- one clause and removes the class outright, so low exploitability is not a reason to
-- leave it.
--
-- Two changes, both defensive, neither altering behaviour:
--   1. SET search_path TO 'public' - name resolution can no longer be influenced.
--   2. Table references schema-qualified - redundant once search_path is pinned, but
--      it matches what handle_new_user() already does, and having the two SECURITY
--      DEFINER functions written the same way is worth more than brevity.
--
-- The delete ordering and the explicit child deletes are left exactly as they were.
-- They are redundant against 001's ON DELETE CASCADE, but this migration is a security
-- fix, not a rewrite of a working function.
--
-- MUST BE RUN AGAINST LIVE. Safe to re-run.

CREATE OR REPLACE FUNCTION public.delete_user_account()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  current_user_id uuid;
BEGIN
  current_user_id := auth.uid();

  IF current_user_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  -- Tables that reference habits (delete before habits)
  DELETE FROM public.completions WHERE habit_id IN (SELECT id FROM public.habits WHERE user_id = current_user_id);
  DELETE FROM public.pledges WHERE habit_id IN (SELECT id FROM public.habits WHERE user_id = current_user_id);
  DELETE FROM public.habit_whys WHERE habit_id IN (SELECT id FROM public.habits WHERE user_id = current_user_id);
  DELETE FROM public.habit_milestones WHERE habit_id IN (SELECT id FROM public.habits WHERE user_id = current_user_id);
  DELETE FROM public.check_ins WHERE habit_id IN (SELECT id FROM public.habits WHERE user_id = current_user_id);

  -- Tables that reference user_id directly
  DELETE FROM public.streak_milestones WHERE user_id = current_user_id;
  DELETE FROM public.freeze_events WHERE user_id = current_user_id;
  DELETE FROM public.unified_streaks WHERE user_id = current_user_id;

  -- Parent tables
  DELETE FROM public.habits WHERE user_id = current_user_id;
  DELETE FROM public.profiles WHERE id = current_user_id;

  -- Auth user last
  DELETE FROM auth.users WHERE id = current_user_id;
END;
$$;
