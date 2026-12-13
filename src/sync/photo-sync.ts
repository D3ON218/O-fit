import { File } from 'expo-file-system';

import { ensurePhotoDir, PHOTO_DIR, photoFile, photoIdOf } from '@/lib/photos';

import { db, storagePath } from './db';
import { PHOTO_BUCKET } from './env';
import { supabase } from './supabase';

const REFERENCED = `
  SELECT image_id AS id FROM garments WHERE image_id IS NOT NULL
  UNION SELECT photo_id FROM profiles WHERE photo_id IS NOT NULL`;

/**
 * Keeps the photos of synced rows on this device: whenever a garment or profile
 * points at a photo that isn't here yet (it was taken on another device), download it.
 * Calls `onDownloaded` so the UI can swap the placeholder art for the photo.
 */
export function startPhotoDownloads(userId: string, onDownloaded: () => void) {
  const abort = new AbortController();
  const failed = new Set<string>();
  let running = false;
  let again = false;

  async function pull() {
    if (running) {
      again = true;
      return;
    }
    running = true;
    try {
      do {
        again = false;
        const rows = await db.getAll<{ id: string }>(REFERENCED);
        const missing = rows.map((r) => r.id).filter((id) => !failed.has(id) && !photoFile(id).exists);
        if (!missing.length) break;
        ensurePhotoDir();
        let got = 0;
        for (const id of missing) {
          if (abort.signal.aborted) return;
          const { data, error } = await supabase.storage.from(PHOTO_BUCKET).createSignedUrl(storagePath(userId, id), 60);
          if (error || !data) {
            failed.add(id); // Not uploaded yet, or deleted: retry on the next change.
            continue;
          }
          try {
            await File.downloadFileAsync(data.signedUrl, photoFile(id), { idempotent: true });
            got++;
          } catch {
            failed.add(id);
          }
        }
        if (got) onDownloaded();
      } while (again && !abort.signal.aborted);
    } finally {
      running = false;
    }
  }

  db.onChangeWithCallback(
    {
      onChange: () => {
        failed.clear();
        pull();
      },
    },
    { tables: ['garments', 'profiles'], throttleMs: 500, signal: abort.signal }
  );
  pull();

  return () => abort.abort();
}

/** Removes cached photos no row points to any more (e.g. garments deleted on another device). */
export async function prunePhotos() {
  if (!PHOTO_DIR.exists) return;
  const rows = await db.getAll<{ id: string }>(REFERENCED);
  const pending = await db.getAll<{ image_uri: string | null }>('SELECT image_uri FROM pending_photos');
  const keep = new Set([...rows.map((r) => r.id), ...pending.map((p) => photoIdOf(p.image_uri ?? undefined))]);
  for (const entry of PHOTO_DIR.list()) {
    if (entry instanceof File && !keep.has(entry.name)) {
      try {
        entry.delete();
      } catch {
        // Ignore: we'll try again next launch.
      }
    }
  }
}
