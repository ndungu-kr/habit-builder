-- 009: handle_new_user() as it actually exists live
--
-- Backfills schema drift. 001 defines this function, but the live version has since
-- been hardened through the dashboard and the two differ. Confirmed 2026-12-25.
--
-- Live adds, relative to 001:
--   * SET search_path TO 'public' - pins name resolution, so a SECURITY DEFINER
--     function cannot be hijacked by a caller-controlled search_path. This is the
--     Supabase linter's "Function Search Path Mutable" warning.
--   * schema-qualified inserts (public.profiles, public.unified_streaks) rather
--     than bare table names.
--
-- Both are strict improvements and the live version is the one to keep, so this
-- captures live rather than reverting to 001's definition.
--
-- Worth noting the inconsistency it leaves: delete_user_account() (006) still has
-- no search_path pin. Whoever hardened this one did not do the other.

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  INSERT INTO public.profiles (id) VALUES (NEW.id);
  INSERT INTO public.unified_streaks (user_id) VALUES (NEW.id);
  RETURN NEW;
END;
$$;
