import type { Garment, PendingPhoto, Profile } from '@/data/types';
import { photoIdOf } from '@/lib/photos';
import { db } from '@/sync/db';
import type { FavoriteRow, GarmentRow, PendingPhotoRow, ProfileRow } from '@/sync/schema';

/**
 * Data access for the closet (Model layer in MVVM).
 * Every read and write of the local SQLite database goes through here; PowerSync queues
 * each write and uploads it to Supabase when an account is signed in.
 * The view-model (src/store/closet.tsx) calls these functions and never writes SQL itself.
 */

/* ----- Reads (live queries: the UI re-renders when the rows change) ----- */

export const QUERIES = {
  profiles: 'SELECT * FROM profiles ORDER BY created_at',
  garments: 'SELECT * FROM garments WHERE profile_id = ? ORDER BY created_at DESC',
  favorites: 'SELECT * FROM favorites WHERE profile_id = ? ORDER BY created_at DESC',
  pendingPhotos: 'SELECT * FROM pending_photos WHERE profile_id = ? ORDER BY position',
  counts: `SELECT p.id AS profile_id,
                  (SELECT COUNT(*) FROM garments g WHERE g.profile_id = p.id) AS items,
                  (SELECT COUNT(*) FROM favorites f WHERE f.profile_id = p.id) AS favs
             FROM profiles p`,
} as const;

export type Row<T> = T & { id: string };
export type { FavoriteRow, GarmentRow, PendingPhotoRow, ProfileRow };
export type CountRow = { profile_id: string; items: number; favs: number };

/* ----- Profiles ----- */

/** Inserts a profile. The very first profile adopts garments saved before profiles existed. */
export function insertProfile(p: Profile, isFirst: boolean) {
  return db.writeTransaction(async (tx) => {
    await tx.execute('INSERT INTO profiles (id, name, color, photo_id, created_at) VALUES (?, ?, ?, ?, ?)', [
      p.id,
      p.name,
      p.color,
      photoIdOf(p.photoUri),
      p.createdAt,
    ]);
    if (isFirst) await tx.execute('UPDATE garments SET profile_id = ? WHERE profile_id IS NULL', [p.id]);
  });
}

/** Updates name and/or photo. Pass only the fields that changed. */
export function updateProfileRow(id: string, patch: { name?: string; photoUri?: string | null }) {
  const sets: string[] = [];
  const args: unknown[] = [];
  if (patch.name !== undefined) {
    sets.push('name = ?');
    args.push(patch.name);
  }
  if (patch.photoUri !== undefined) {
    sets.push('photo_id = ?');
    args.push(photoIdOf(patch.photoUri ?? undefined));
  }
  if (!sets.length) return Promise.resolve();
  return db.execute(`UPDATE profiles SET ${sets.join(', ')} WHERE id = ?`, [...args, id]);
}

/** Photo files that belong to a profile's closet, so the caller can delete them from disk. */
export async function profileFiles(id: string) {
  const garments = await db.getAll<{ image_id: string | null }>('SELECT image_id FROM garments WHERE profile_id = ?', [id]);
  const pending = await db.getAll<{ image_uri: string | null }>('SELECT image_uri FROM pending_photos WHERE profile_id = ?', [id]);
  return { garmentPhotoIds: garments.map((g) => g.image_id), pendingUris: pending.map((p) => p.image_uri) };
}

/** Deletes a profile with its garments, outfits and pending photos, in one transaction. */
export function deleteProfileRows(id: string) {
  return db.writeTransaction(async (tx) => {
    await tx.execute('DELETE FROM favorites WHERE profile_id = ?', [id]);
    await tx.execute('DELETE FROM garments WHERE profile_id = ?', [id]);
    await tx.execute('DELETE FROM pending_photos WHERE profile_id = ?', [id]);
    await tx.execute('DELETE FROM profiles WHERE id = ?', [id]);
  });
}

/**
 * Moves everything owned by `others` into `baseId` and deletes the emptied profiles.
 * Garments are re-pointed before the profile is deleted, so Supabase's cascade never removes them.
 */
export function mergeProfileRows(others: string[], baseId: string) {
  return db.writeTransaction(async (tx) => {
    for (const id of others) {
      const top = await tx.get<{ m: number }>('SELECT COALESCE(MAX(position), -1) AS m FROM pending_photos WHERE profile_id = ?', [baseId]);
      await tx.execute('UPDATE garments SET profile_id = ? WHERE profile_id = ?', [baseId, id]);
      await tx.execute('UPDATE favorites SET profile_id = ? WHERE profile_id = ?', [baseId, id]);
      await tx.execute('UPDATE pending_photos SET profile_id = ?, position = position + ? WHERE profile_id = ?', [baseId, top.m + 1, id]);
      await tx.execute('DELETE FROM profiles WHERE id = ?', [id]);
    }
  });
}

/* ----- Garments ----- */

export function insertGarment(profileId: string, g: Garment) {
  return db.execute(
    'INSERT INTO garments (id, profile_id, name, cat, kind, fill, bg, image_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [g.id, profileId, g.name, g.cat, g.kind, g.fill, g.bg, photoIdOf(g.imageUri), g.createdAt]
  );
}

export function renameGarment(id: string, name: string) {
  return db.execute('UPDATE garments SET name = ? WHERE id = ?', [name, id]);
}

/** Deletes a garment and the saved outfits that used it (an outfit can't be shown with a piece missing). */
export function deleteGarment(id: string, staleFavIds: string[]) {
  return db.writeTransaction(async (tx) => {
    for (const f of staleFavIds) await tx.execute('DELETE FROM favorites WHERE id = ?', [f]);
    await tx.execute('DELETE FROM garments WHERE id = ?', [id]);
  });
}

/** Empties a profile's closet but keeps the profile. */
export function clearProfileCloset(profileId: string) {
  return db.writeTransaction(async (tx) => {
    await tx.execute('DELETE FROM favorites WHERE profile_id = ?', [profileId]);
    await tx.execute('DELETE FROM garments WHERE profile_id = ?', [profileId]);
    await tx.execute('DELETE FROM pending_photos WHERE profile_id = ?', [profileId]);
  });
}

/* ----- Saved outfits ----- */

export function insertFavorite(profileId: string, id: string, garmentIds: string[], name: string | null) {
  return db.execute('INSERT INTO favorites (id, profile_id, name, item_ids, created_at) VALUES (?, ?, ?, ?, ?)', [
    id,
    profileId,
    name,
    JSON.stringify(garmentIds),
    Date.now(),
  ]);
}

export function deleteFavorite(id: string) {
  return db.execute('DELETE FROM favorites WHERE id = ?', [id]);
}

/* ----- Pending photos (Selector inbox, never uploaded) ----- */

export function insertPendingPhotos(profileId: string, list: PendingPhoto[], startPosition: number) {
  return db.writeTransaction(async (tx) => {
    for (const [i, p] of list.entries()) {
      await tx.execute(
        'INSERT INTO pending_photos (id, profile_id, name, kind, fill, bg, image_uri, position) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [p.id, profileId, p.name, p.kind, p.fill, p.bg, p.imageUri ?? null, startPosition + i]
      );
    }
  });
}

export function deletePendingPhoto(id: string) {
  return db.execute('DELETE FROM pending_photos WHERE id = ?', [id]);
}
