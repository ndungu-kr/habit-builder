import { create } from 'zustand';
import { supabase } from '@/lib/supabase';
import { Habit, ScheduleType, Weekday, GoalUnit } from '@/types';
import { MAX_ACTIVE_HABITS } from '@/lib/constants';
import { removeImages } from '@/lib/storage';

interface NewHabit {
  name: string;
  color: string;
  schedule_type: ScheduleType;
  scheduled_days: Weekday[] | null;
  goal_value: number;
  goal_unit: GoalUnit;
}

interface HabitState {
  habits: Habit[];
  archivedHabits: Habit[];
  isLoading: boolean;
  fetchHabits: () => Promise<void>;
  fetchArchivedHabits: () => Promise<void>;
  addHabit: (habit: NewHabit) => Promise<string | null>;
  deleteHabit: (id: string) => Promise<string | null>;
  archiveHabit: (id: string) => Promise<string | null>;
  reactivateHabit: (id: string) => Promise<string | null>;
  reorderHabits: (orderedIds: string[]) => Promise<string | null>;
  updateHabit: (id: string, updates: Partial<{
    name: string;
    color: string;
    goal_value: number;
    goal_unit: GoalUnit;
    schedule_type: ScheduleType;
    scheduled_days: Weekday[] | null;
  }>) => Promise<string | null>;
}

export const useHabitStore = create<HabitState>((set, get) => ({
  habits: [],
  archivedHabits: [],
  isLoading: false,

  fetchHabits: async () => {
    set({ isLoading: true });

    const { data: { user } } = await supabase.auth.getUser();
    if (!user) {
      set({ isLoading: false });
      return;
    }

    const { data, error } = await supabase
      .from('habits')
      .select('*')
      .eq('user_id', user.id)
      .eq('is_active', true)
      .order('sort_order', { ascending: true });

    set({
      habits: error ? [] : (data as Habit[]),
      isLoading: false,
    });
  },

  fetchArchivedHabits: async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;

    const { data, error } = await supabase
      .from('habits')
      .select('*')
      .eq('user_id', user.id)
      .eq('is_active', false)
      .order('updated_at', { ascending: false });

    if (!error) {
      set({ archivedHabits: data as Habit[] });
    }
  },

  addHabit: async (newHabit) => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return 'Not logged in';

      // Authoritative cap check, counted fresh from the database rather than from
      // local state. The home FAB checks before navigating too, but that reads the
      // client's habits array, which can be stale - on a cold start it is still []
      // until fetchHabits() resolves. The write path is the only place the limit
      // can actually be guaranteed, so it is enforced here as well.
      const { count, error: countError } = await supabase
        .from('habits')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', user.id)
        .eq('is_active', true);
      if (countError) return countError.message;
      if ((count ?? 0) >= MAX_ACTIVE_HABITS) {
        return `You already have ${MAX_ACTIVE_HABITS} active habits. Archive one first.`;
      }

      const currentHabits = get().habits;
      const nextSortOrder = currentHabits.length;

      const { error } = await supabase.from('habits').insert({
        user_id: user.id,
        name: newHabit.name,
        color: newHabit.color,
        schedule_type: newHabit.schedule_type,
        scheduled_days: newHabit.scheduled_days,
        goal_value: newHabit.goal_value,
        goal_unit: newHabit.goal_unit,
        sort_order: nextSortOrder,
      });

      if (error) return error.message;

      await get().fetchHabits();
      return null;
    } catch (e: any) {
      return e.message || 'Failed to create habit';
    }
  },

  deleteHabit: async (id) => {
    try {
      // Read the image paths BEFORE deleting. The habit_whys rows go with the habit
      // via ON DELETE CASCADE, and once they are gone there is no way to work out
      // which files belonged to it.
      const { data: whys } = await supabase
        .from('habit_whys')
        .select('image_path')
        .eq('habit_id', id);

      const { error } = await supabase
        .from('habits')
        .delete()
        .eq('id', id);

      if (error) return error.message;

      await removeImages((whys ?? []).map((w: { image_path: string | null }) => w.image_path));

      await get().fetchHabits();
      return null;
    } catch (e: any) {
      return e.message || 'Failed to delete habit';
    }
  },

  archiveHabit: async (id) => {
    try {
      const { error } = await supabase
        .from('habits')
        .update({ is_active: false })
        .eq('id', id);

      if (error) return error.message;

      await get().fetchHabits();
      await get().fetchArchivedHabits();
      return null;
    } catch (e: any) {
      return e.message || 'Failed to archive habit';
    }
  },

  reactivateHabit: async (id) => {
    try {
      const activeCount = get().habits.length;
      if (activeCount >= MAX_ACTIVE_HABITS) {
        return `You already have ${MAX_ACTIVE_HABITS} active habits. Archive one first.`;
      }

      const nextSortOrder = activeCount;

      const { error } = await supabase
        .from('habits')
        .update({ is_active: true, sort_order: nextSortOrder })
        .eq('id', id);

      if (error) return error.message;

      await get().fetchHabits();
      await get().fetchArchivedHabits();
      return null;
    } catch (e: any) {
      return e.message || 'Failed to reactivate habit';
    }
  },

  reorderHabits: async (orderedIds) => {
    try {
      const updates = orderedIds.map((id, index) =>
        supabase.from('habits').update({ sort_order: index }).eq('id', id)
      );

      const results = await Promise.all(updates);
      const firstError = results.find((r) => r.error);
      if (firstError?.error) return firstError.error.message;

      await get().fetchHabits();
      return null;
    } catch (e: any) {
      return e.message || 'Failed to reorder habits';
    }
  },
  updateHabit: async (id, updates) => {
    try {
      const { error } = await supabase
        .from('habits')
        .update(updates)
        .eq('id', id);

      if (error) return error.message;

      await get().fetchHabits();
      return null;
    } catch (e: any) {
      return e.message || 'Failed to update habit';
    }
  },
}));