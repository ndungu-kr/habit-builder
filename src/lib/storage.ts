import { supabase } from '@/lib/supabase';

// The single bucket. Holds both why images and avatars despite the name.
export const WHY_IMAGES_BUCKET = 'why-images';

// How long a signed image URL stays valid.
//
// One hour matches the home screen's refresh() cadence (mount, tab focus, app
// foreground), so URLs get re-signed naturally as the user moves around rather
// than needing a timer. It also bounds a subtler problem: Supabase evaluates
// storage policies when a signed URL is *created*, not when it is used, so a
// link keeps working for its full lifetime even after a policy tightens.
export const SIGNED_URL_TTL_SECONDS = 3600;

// Object layout.
//
// The first path segment MUST be the user's id. That is the whole reason this
// module exists: storage policies scope per user with
// (storage.foldername(name))[1] = auth.uid(), which only works if the uid leads
// the path. The old layout ({habitId}/... and avatars/...) could never satisfy
// that, which is why the bucket ended up public with permissive policies.
export function whyImagePath(userId: string, habitId: string): string {
  return `${userId}/whys/${habitId}/${Date.now()}.jpg`;
}

export function avatarPath(userId: string): string {
  return `${userId}/avatar/${Date.now()}.jpg`;
}

// Remove objects from the bucket. Returns an error string, or null on success.
//
// Storage does not cascade from the database, so every delete path has to do this
// explicitly - deleting a why row, a habit or an account otherwise leaves the files
// behind. This was impossible before 013: the only DELETE policy required a
// uid-prefixed path, and no app path had one, so remove() always matched nothing.
//
// Best-effort by design. Callers delete the database rows first and treat a storage
// failure as something to log rather than something to fail the user's action over:
// an orphaned file can be cleaned up later, a half-deleted habit cannot.
export async function removeImages(
  paths: (string | null | undefined)[]
): Promise<string | null> {
  const toRemove = Array.from(new Set(paths.filter((p): p is string => !!p)));
  if (toRemove.length === 0) return null;

  const { error } = await supabase.storage.from(WHY_IMAGES_BUCKET).remove(toRemove);
  if (error) {
    console.error('[storage.removeImages]', toRemove, error);
    return error.message;
  }
  return null;
}

// Sign a single path. Returns null instead of throwing - a missing image should
// leave a gap in the grid, not take the screen down.
export async function signImagePath(path: string | null | undefined): Promise<string | null> {
  if (!path) return null;

  const { data, error } = await supabase.storage
    .from(WHY_IMAGES_BUCKET)
    .createSignedUrl(path, SIGNED_URL_TTL_SECONDS);

  if (error || !data?.signedUrl) {
    console.error('[storage.signImagePath]', path, error);
    return null;
  }
  return data.signedUrl;
}

// Sign many paths in one request, returning a path -> signed URL map.
//
// Batched deliberately. Signing per render would also defeat caching: each
// signed URL carries a unique ?token=, and Supabase's CDN treats every token as
// its own cache key, so a fresh URL per render never warms the cache. Callers
// sign once per fetch and reuse the result for the session. Pair this with
// expo-image's `cacheKey` set to the stable path so the device cache survives a
// URL rotation too.
export async function signImagePaths(
  paths: (string | null | undefined)[]
): Promise<Record<string, string>> {
  const unique = Array.from(new Set(paths.filter((p): p is string => !!p)));
  if (unique.length === 0) return {};

  const { data, error } = await supabase.storage
    .from(WHY_IMAGES_BUCKET)
    .createSignedUrls(unique, SIGNED_URL_TTL_SECONDS);

  if (error || !data) {
    console.error('[storage.signImagePaths]', error);
    return {};
  }

  const signed: Record<string, string> = {};
  for (const row of data) {
    if (row.path && row.signedUrl && !row.error) signed[row.path] = row.signedUrl;
    else if (row.error) console.error('[storage.signImagePaths]', row.path, row.error);
  }
  return signed;
}
