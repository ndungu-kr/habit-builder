-- 006: delete_user_account()
--
-- Backfills schema drift. This function was created through the Supabase dashboard
-- and never captured as a migration, so account deletion (app/(tabs)/settings.tsx)
-- would error on any project provisioned from migrations alone.
--
-- Captured verbatim from the live definition on 2026-12-25, deliberately unchanged.
--
-- Two notes for whoever touches this next:
--
-- 1. It deletes every child row explicitly even though 001 declares ON DELETE
--    CASCADE from auth.users throughout, so the cascades would handle it. The
--    explicit deletes are harmless and the ordering is correct, so this is left
--    as-is rather than "simplified" against a live, working function.
--
-- 2. It has no `SET search_path`, unlike handle_new_user() which sets it to
--    'public'. A SECURITY DEFINER function with a mutable search_path is the
--    pattern Supabase's own linter flags. Hardening it is a one-line change but a
--    deliberate change to live behaviour, so it is NOT done here - raise it
--    separately.
--
-- Storage objects are NOT removed by this function. They do not cascade, so why
-- images and avatars survive account deletion. See 007 for why deleting them is
-- currently impossible anyway.

CREATE OR REPLACE FUNCTION public.delete_user_account()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  current_user_id uuid;
BEGIN
  current_user_id := auth.uid();

  IF current_user_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  -- Tables that reference habits (delete before habits)
  DELETE FROM completions WHERE habit_id IN (SELECT id FROM habits WHERE user_id = current_user_id);
  DELETE FROM pledges WHERE habit_id IN (SELECT id FROM habits WHERE user_id = current_user_id);
  DELETE FROM habit_whys WHERE habit_id IN (SELECT id FROM habits WHERE user_id = current_user_id);
  DELETE FROM habit_milestones WHERE habit_id IN (SELECT id FROM habits WHERE user_id = current_user_id);
  DELETE FROM check_ins WHERE habit_id IN (SELECT id FROM habits WHERE user_id = current_user_id);

  -- Tables that reference user_id directly
  DELETE FROM streak_milestones WHERE user_id = current_user_id;
  DELETE FROM freeze_events WHERE user_id = current_user_id;
  DELETE FROM unified_streaks WHERE user_id = current_user_id;

  -- Parent tables
  DELETE FROM habits WHERE user_id = current_user_id;
  DELETE FROM profiles WHERE id = current_user_id;

  -- Auth user last
  DELETE FROM auth.users WHERE id = current_user_id;
END;
$$;
