-- 005: Why image aspect ratio
--
-- Backfills schema drift. This column was added through the Supabase dashboard and
-- never captured as a migration, so a project provisioned from migrations alone
-- would reject every image why on insert.
--
-- Written by src/stores/whyStore.ts on insert as width / height. Left NULL for text
-- whys and for image whys created before the column existed; habit-detail.tsx and
-- pledge.tsx both read it and fall back when it is NULL.
--
-- REAL, not NUMERIC: confirmed against the live column on 2026-12-25. A float is the
-- right shape for a ratio and REAL is what the dashboard created.
--
-- IF NOT EXISTS so this is safe to apply to the live project, which already has it.

ALTER TABLE habit_whys
  ADD COLUMN IF NOT EXISTS image_aspect_ratio REAL;
