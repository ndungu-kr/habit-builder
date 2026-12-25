import { create } from 'zustand';
import { supabase } from '@/lib/supabase';
import { Profile } from '@/types';
import { signImagePath } from '@/lib/storage';

interface ProfileState {
  profile: Profile | null;
  // Signed URL for profile.avatar_path. Separate from Profile so that type stays a
  // faithful database row, and because the URL expires while the path does not.
  avatarSignedUrl: string | null;
  isLoading: boolean;
  fetchProfile: () => Promise<void>;
  updateProfile: (updates: Partial<Profile>) => Promise<string | null>;
}

export const useProfileStore = create<ProfileState>((set, get) => ({
  profile: null,
  avatarSignedUrl: null,
  isLoading: false,

  fetchProfile: async () => {
    set({ isLoading: true });
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { set({ isLoading: false }); return; }

    const { data } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', user.id)
      .single();

    set({
      profile: data ?? null,
      avatarSignedUrl: await signImagePath(data?.avatar_path),
      isLoading: false,
    });
  },

  updateProfile: async (updates) => {
    const { profile } = get();
    if (!profile) return 'No profile loaded';

    try {
      const { data, error } = await supabase
        .from('profiles')
        .update(updates)
        .eq('id', profile.id)
        .select()
        .single();

      if (error) return error.message;
      if (data) {
        // Re-sign only when the avatar actually changed, so a name edit does not
        // cost a storage round trip.
        const avatarChanged = data.avatar_path !== profile.avatar_path;
        set({
          profile: data,
          avatarSignedUrl: avatarChanged
            ? await signImagePath(data.avatar_path)
            : get().avatarSignedUrl,
        });
      }
      return null;
    } catch (e: any) {
      return e.message || 'Failed to update profile';
    }
  },
}));