import AsyncStorage from '@react-native-async-storage/async-storage';

import type { Closet, Prefs, Profile } from '@/data/types';
import { photoIdOf } from '@/lib/photos';

import { db } from './db';

const DONE_KEY = 'ofit:sql-migrated';
const V2_KEY = 'ofit:v2';
const V1_KEY = 'ofit:v1';

type V2 = {
  profiles: Profile[];
  closets: Record<string, Closet>;
  current: string | null;
  prefs: Prefs;
  seenSplash: boolean;
  legacy?: Closet;
};

/**
 * One-time move of the closet saved by earlier versions (AsyncStorage) into the
 * PowerSync database. Imported rows join the upload queue, so the first account
 * this device signs in to receives them. Returns the device settings that were
 * stored alongside, or null when there was nothing to migrate.
 */
export async function migrateLegacyStorage(): Promise<Partial<V2> | null> {
  if (await AsyncStorage.getItem(DONE_KEY)) return null;

  let root: V2 | null = null;
  const v2 = await AsyncStorage.getItem(V2_KEY);
  if (v2) root = JSON.parse(v2) as V2;
  else {
    const v1 = await AsyncStorage.getItem(V1_KEY);
    if (v1) root = { profiles: [], closets: {}, current: null, prefs: { askProfileOnOpen: false }, seenSplash: true, legacy: JSON.parse(v1) as Closet };
  }

  if (root) {
    const r = root;
    await db.writeTransaction(async (tx) => {
      const closets: [string | null, Closet][] = Object.entries(r.closets ?? {});
      if (r.legacy) closets.push([null, r.legacy]);

      for (const p of r.profiles ?? []) {
        await tx.execute('INSERT OR IGNORE INTO profiles (id, name, color, photo_id, created_at) VALUES (?, ?, ?, ?, ?)', [
          p.id,
          p.name,
          p.color,
          photoIdOf(p.photoUri),
          p.createdAt,
        ]);
      }
      for (const [profileId, c] of closets) {
        for (const g of c.items ?? []) {
          await tx.execute(
            'INSERT OR IGNORE INTO garments (id, profile_id, name, cat, kind, fill, bg, image_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
            [g.id, profileId, g.name, g.cat, g.kind, g.fill, g.bg, photoIdOf(g.imageUri), g.createdAt]
          );
        }
        // Favorites used to need a profile; legacy (pre-profile) ones are adopted with their garments only.
        if (profileId) {
          for (const f of c.favs ?? []) {
            await tx.execute('INSERT OR IGNORE INTO favorites (id, profile_id, name, item_ids, created_at) VALUES (?, ?, ?, ?, ?)', [
              f.id,
              profileId,
              f.name ?? null,
              JSON.stringify(f.items.map((g) => g.id)),
              f.when,
            ]);
          }
        }
        for (const [i, p] of (c.photos ?? []).entries()) {
          await tx.execute(
            'INSERT OR IGNORE INTO pending_photos (id, profile_id, name, kind, fill, bg, image_uri, position) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
            [p.id, profileId, p.name, p.kind, p.fill, p.bg, p.imageUri ?? null, i]
          );
        }
      }
    });
  }

  // The old keys are left in place as a backup; this flag keeps the import from running twice.
  await AsyncStorage.setItem(DONE_KEY, '1');
  return root ? { current: root.current, prefs: root.prefs, seenSplash: root.seenSplash } : null;
}
