-- 010: DELETE policy for streak_milestones
--
-- src/stores/streakStore.ts revertTodaysIncrement() deletes the streak milestone row
-- when it rolls back an increment that crossed a threshold. streak_milestones had
-- only SELECT, INSERT and UPDATE policies (in 002 and live), so row-level security
-- matched zero rows and the delete did nothing.
--
-- It did not error. PostgREST reports success for a delete that RLS filtered to
-- nothing, so the client saw no error and the milestone silently survived the undo -
-- leaving a milestone in the Journey gallery for a streak the user no longer had.
--
-- Same shape as the DELETE policies on completions, habits and habit_whys, which is
-- what makes streak_milestones the odd one out: it was the only table the client
-- deletes from without one.
--
-- Not added for habit_milestones: nothing ever deletes from it. If per-habit
-- milestone rollback is ever built, it will hit this exact wall.
--
-- Drop-then-create, so this is safe to re-run and safe against the live project.

DROP POLICY IF EXISTS "Users can delete own streak milestones" ON streak_milestones;
CREATE POLICY "Users can delete own streak milestones"
  ON streak_milestones FOR DELETE
  USING (user_id = auth.uid());
