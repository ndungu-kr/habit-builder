import { create } from 'zustand';
import { supabase } from '@/lib/supabase';
import { HabitWhy } from '@/types';
import { File } from 'expo-file-system';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { WHY_IMAGES_BUCKET, whyImagePath, signImagePath, signImagePaths, removeImages } from '@/lib/storage';
interface WhyState {
  whysByHabit: Record<string, HabitWhy[]>;
  // Storage path -> signed URL, refreshed on every fetch. Kept out of HabitWhy so
  // that type stays a faithful database row.
  signedUrls: Record<string, string>;
  isLoading: boolean;
  fetchWhysForHabits: (habitIds: string[]) => Promise<void>;
  addWhy: (habitId: string, textContent: string, color: string) => Promise<string | null>;
  addImageWhy: (habitId: string, imageUri: string, caption: string, color: string, width: number, height: number) => Promise<string | null>;
  updateWhy: (whyId: string, habitId: string, updates: { text_content?: string; caption?: string | null; color?: string }) => Promise<string | null>;  
  deleteWhy: (whyId: string, habitId: string) => Promise<string | null>;
  toggleFeatured: (whyId: string, habitId: string) => Promise<string | null>;
  reorderWhys: (habitId: string, orderedIds: string[]) => Promise<string | null>;
}

export const useWhyStore = create<WhyState>((set, get) => ({
  whysByHabit: {},
  signedUrls: {},
  isLoading: false,

  fetchWhysForHabits: async (habitIds) => {
    if (habitIds.length === 0) return;
    set({ isLoading: true });

    const { data } = await supabase
      .from('habit_whys')
      .select('*')
      .in('habit_id', habitIds)
      .order('sort_order');

    const grouped: Record<string, HabitWhy[]> = {};
    habitIds.forEach((id) => { grouped[id] = []; });
    (data ?? []).forEach((w: HabitWhy) => {
      if (!grouped[w.habit_id]) grouped[w.habit_id] = [];
      grouped[w.habit_id].push(w);
    });

    // Sign every image path in one request rather than per card
    const signedUrls = await signImagePaths((data ?? []).map((w: HabitWhy) => w.image_path));

    set({ whysByHabit: grouped, signedUrls, isLoading: false });
  },

  addWhy: async (habitId, textContent, color) => {
    try {
      const { whysByHabit } = get();
      const existing = whysByHabit[habitId] ?? [];
      const sortOrder = existing.length;
      const isFeatured = existing.length === 0;

      const { data, error } = await supabase
        .from('habit_whys')
        .insert({
          habit_id: habitId,
          type: 'text',
          text_content: textContent,
          color,
          sort_order: sortOrder,
          is_featured: isFeatured,
        })
        .select()
        .single();

      if (error) return error.message;

      if (data) {
        set({
          whysByHabit: {
            ...whysByHabit,
            [habitId]: [...existing, data],
          },
        });
      }
      return null;
    } catch (e: any) {
      return e.message || 'Failed to add why';
    }
  },

  addImageWhy: async (habitId, imageUri, caption, color, width, height) => {
    try {
      const { whysByHabit } = get();
      const existing = whysByHabit[habitId] ?? [];
      const sortOrder = existing.length;
      const isFeatured = existing.length === 0;

      const maxDim = 900;
      const resizeOp = width > height
        ? { width: Math.min(width, maxDim) }
        : { height: Math.min(height, maxDim) };

      const manipulated = await manipulateAsync(
        imageUri,
        [{ resize: resizeOp }],
        { compress: 0.6, format: SaveFormat.JPEG }
      );

      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return 'Not logged in';

      const fileName = whyImagePath(user.id, habitId);
      const file = new File(manipulated.uri);
      const base64 = await file.base64();
      const binaryString = atob(base64);
      const bytes = new Uint8Array(binaryString.length);
      for (let i = 0; i < binaryString.length; i++) {
        bytes[i] = binaryString.charCodeAt(i);
      }

      const { error: uploadError } = await supabase.storage
        .from(WHY_IMAGES_BUCKET)
        .upload(fileName, bytes, { contentType: 'image/jpeg' });
      if (uploadError) return uploadError.message;

      const aspectRatio = width / height;

      const { data, error } = await supabase
        .from('habit_whys')
        .insert({
          habit_id: habitId,
          type: 'image',
          text_content: null,
          image_path: fileName,
          caption: caption || null,
          image_aspect_ratio: aspectRatio,
          color,
          sort_order: sortOrder,
          is_featured: isFeatured,
        })
        .select()
        .single();

      if (error) {
        // The upload already succeeded, so without this the file is orphaned the
        // instant the insert fails - a file that no row will ever point at.
        await removeImages([fileName]);
        return error.message;
      }

      if (data) {
        // Sign the new path straight away so the card renders without a refetch
        const signedUrl = await signImagePath(fileName);
        set({
          whysByHabit: {
            ...whysByHabit,
            [habitId]: [...existing, data],
          },
          signedUrls: signedUrl
            ? { ...get().signedUrls, [fileName]: signedUrl }
            : get().signedUrls,
        });
      }
      return null;
    } catch (e: any) {
      return e.message || 'Failed to upload image';
    }
  },

  updateWhy: async (whyId, habitId, updates) => {
    try {
      const { error } = await supabase
        .from('habit_whys')
        .update(updates)
        .eq('id', whyId);

      if (error) return error.message;

      const { whysByHabit } = get();
      const updated = (whysByHabit[habitId] ?? []).map((w) =>
        w.id === whyId ? { ...w, ...updates } : w
      );
      set({
        whysByHabit: {
          ...whysByHabit,
          [habitId]: updated,
        },
      });
      return null;
    } catch (e: any) {
      return e.message || 'Failed to update why';
    }
  },

  deleteWhy: async (whyId, habitId) => {
    try {
      const { whysByHabit } = get();
      const imagePath = (whysByHabit[habitId] ?? []).find((w) => w.id === whyId)?.image_path;

      const { error } = await supabase.from('habit_whys').delete().eq('id', whyId);
      if (error) return error.message;

      // Row first, then the file. If the row delete fails we must not remove an image
      // it still points at; a failed file delete only leaves a recoverable orphan.
      await removeImages([imagePath]);

      const updated = (whysByHabit[habitId] ?? []).filter((w) => w.id !== whyId);
      set({
        whysByHabit: {
          ...whysByHabit,
          [habitId]: updated,
        },
      });
      return null;
    } catch (e: any) {
      return e.message || 'Failed to delete why';
    }
  },

  toggleFeatured: async (whyId, habitId) => {
    try {
      const { whysByHabit } = get();
      const whys = whysByHabit[habitId] ?? [];
      const target = whys.find((w) => w.id === whyId);
      if (!target) return null;

      const newFeatured = !target.is_featured;

      if (newFeatured) {
        const otherIds = whys.filter((w) => w.id !== whyId && w.is_featured).map((w) => w.id);
        if (otherIds.length > 0) {
          await supabase
            .from('habit_whys')
            .update({ is_featured: false })
            .in('id', otherIds);
        }
      }

      const { error } = await supabase
        .from('habit_whys')
        .update({ is_featured: newFeatured })
        .eq('id', whyId);

      if (error) return error.message;

      const { data } = await supabase
        .from('habit_whys')
        .select('*')
        .eq('habit_id', habitId)
        .order('sort_order');

      set({
        whysByHabit: {
          ...whysByHabit,
          [habitId]: data ?? [],
        },
      });
      return null;
    } catch (e: any) {
      return e.message || 'Failed to update featured status';
    }
  },

  reorderWhys: async (habitId, orderedIds) => {
    try {
      const updates = orderedIds.map((id, index) =>
        supabase.from('habit_whys').update({ sort_order: index }).eq('id', id)
      );

      const results = await Promise.all(updates);
      const firstError = results.find((r) => r.error);
      if (firstError?.error) return firstError.error.message;

      // Update local state to reflect new order
      const { whysByHabit } = get();
      const whys = whysByHabit[habitId] ?? [];
      const reordered = orderedIds
        .map((id, index) => {
          const why = whys.find((w) => w.id === id);
          return why ? { ...why, sort_order: index } : null;
        })
        .filter(Boolean) as HabitWhy[];

      set({
        whysByHabit: {
          ...whysByHabit,
          [habitId]: reordered,
        },
      });
      return null;
    } catch (e: any) {
      return e.message || 'Failed to reorder whys';
    }
  },
}));