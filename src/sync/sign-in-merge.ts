import AsyncStorage from '@react-native-async-storage/async-storage';

import { deletePhoto, photoUriOf } from '@/lib/photos';

import { db } from './db';
import { supabase } from './supabase';

/**
 * First sign-in on a phone that already has profiles: decides whether to ask the user,
 * and applies their answer to the local database before anything is uploaded.
 */

/** A profile as shown in the sign-in choice. */
export type ProfileBrief = { id: string; name: string; color: string };

/** What to do with this device's profiles when the account already has some. */
export type MergeChoice = {
  /** Profiles that exist only on this device. */
  local: ProfileBrief[];
  /** Profiles already in the account. */
  remote: ProfileBrief[];
};

/** Per local profile: upload it as is, drop it, or pour its garments into an account profile. */
export type ProfileFate = { kind: 'upload' } | { kind: 'discard' } | { kind: 'into'; remoteId: string };

export type MergePlan = { kind: 'all' } | { kind: 'account' } | { kind: 'each'; fates: Record<string, ProfileFate> };

/** Remembers which account this device already synced with, so the choice is asked only on a real first sign-in. */
export const SYNCED_KEY = 'ofit:synced-user';

/**
 * Decides whether to ask before uploading: only when this device hasn't synced with the account yet,
 * has profiles of its own, and the account already has profiles too.
 */
export async function needsChoice(userId: string): Promise<MergeChoice | null> {
  if ((await AsyncStorage.getItem(SYNCED_KEY)) === userId) return null;
  const local = await db.getAll<ProfileBrief>('SELECT id, name, color FROM profiles ORDER BY created_at');
  if (!local.length) return null;
  const { data, error } = await supabase.from('profiles').select('id, name, color').order('created_at');
  if (error || !data?.length) return null; // Offline or empty account: just upload everything.
  const remoteIds = new Set(data.map((p) => p.id as string));
  const localOnly = local.filter((p) => !remoteIds.has(p.id));
  return localOnly.length ? { local: localOnly, remote: data as ProfileBrief[] } : null;
}

/** Applies the choice to the local database before the first upload. */
export async function applyPlan(plan: MergePlan, choice: MergeChoice) {
  if (plan.kind === 'all') return;
  const fates: Record<string, ProfileFate> =
    plan.kind === 'account' ? Object.fromEntries(choice.local.map((p) => [p.id, { kind: 'discard' } as const])) : plan.fates;
  const photos: (string | null)[] = [];
  await db.writeTransaction(async (tx) => {
    for (const p of choice.local) {
      const fate = fates[p.id] ?? { kind: 'upload' };
      if (fate.kind === 'upload') continue;
      if (fate.kind === 'into') {
        await tx.execute('UPDATE garments SET profile_id = ? WHERE profile_id = ?', [fate.remoteId, p.id]);
        await tx.execute('UPDATE favorites SET profile_id = ? WHERE profile_id = ?', [fate.remoteId, p.id]);
        await tx.execute('UPDATE pending_photos SET profile_id = ? WHERE profile_id = ?', [fate.remoteId, p.id]);
      } else {
        const g = await tx.getAll<{ image_id: string | null }>('SELECT image_id FROM garments WHERE profile_id = ?', [p.id]);
        photos.push(...g.map((x) => x.image_id));
        await tx.execute('DELETE FROM favorites WHERE profile_id = ?', [p.id]);
        await tx.execute('DELETE FROM garments WHERE profile_id = ?', [p.id]);
        await tx.execute('DELETE FROM pending_photos WHERE profile_id = ?', [p.id]);
      }
      const prof = await tx.getOptional<{ photo_id: string | null }>('SELECT photo_id FROM profiles WHERE id = ?', [p.id]);
      photos.push(prof?.photo_id ?? null);
      await tx.execute('DELETE FROM profiles WHERE id = ?', [p.id]);
    }
  });
  photos.forEach((id) => id && deletePhoto(photoUriOf(id)));
}
