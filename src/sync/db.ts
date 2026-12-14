import { PowerSyncDatabase, UpdateType, type Authenticator, type CrudEntry, type MutationUploader } from '@powersync/react-native';

import { photoFile } from '@/lib/photos';

import { ENV, PHOTO_BUCKET } from './env';
import { AppSchema } from './schema';
import { supabase } from './supabase';

export const db = new PowerSyncDatabase({
  schema: AppSchema,
  database: { dbFilename: 'ofit.db' },
});

/** Tables the uploader sends to Supabase, and the column on each that names a photo. */
const PHOTO_COLUMN: Record<string, string | undefined> = {
  profiles: 'photo_id',
  garments: 'image_id',
  favorites: undefined,
};

/**
 * Postgres errors that will fail the same way on every retry: data exceptions (22),
 * integrity violations (23) and permission errors (42501). Retrying them would block
 * the upload queue forever, so the transaction is dropped and logged instead.
 */
const FATAL = [/^22...$/, /^23...$/, /^42501$/];

async function currentUserId() {
  const { data } = await supabase.auth.getSession();
  return data.session?.user.id ?? null;
}

export const storagePath = (userId: string, photoId: string) => `${userId}/${photoId}`;

/** Uploads a local photo before the row that points at it, so other devices never see a dangling id. */
async function uploadPhoto(userId: string, photoId: string) {
  const file = photoFile(photoId);
  if (!file.exists) return; // Already in the cloud (it came from another device) or gone.
  const body = await file.arrayBuffer();
  const { error } = await supabase.storage
    .from(PHOTO_BUCKET)
    .upload(storagePath(userId, photoId), body, { contentType: 'image/jpeg', upsert: true });
  if (error) throw error;
}

async function removePhoto(userId: string, photoId: unknown) {
  if (typeof photoId !== 'string' || !photoId) return;
  // A failed delete only leaves an orphan behind; it must not block the queue.
  await supabase.storage.from(PHOTO_BUCKET).remove([storagePath(userId, photoId)]).catch(() => {});
}

async function applyEntry(userId: string, op: CrudEntry) {
  const table = supabase.from(op.table);
  const photoCol = PHOTO_COLUMN[op.table];
  const newPhoto = photoCol ? op.opData?.[photoCol] : undefined;
  const oldPhoto = photoCol ? op.previousValues?.[photoCol] : undefined;

  if (typeof newPhoto === 'string' && newPhoto) await uploadPhoto(userId, newPhoto);

  let result;
  switch (op.op) {
    case UpdateType.PUT:
      result = await table.upsert({ ...op.opData, id: op.id });
      break;
    case UpdateType.PATCH:
      result = await table.update(op.opData ?? {}).eq('id', op.id);
      break;
    case UpdateType.DELETE:
      result = await table.delete().eq('id', op.id);
      break;
  }
  if (result?.error) throw result.error;

  if (op.op === UpdateType.DELETE) await removePhoto(userId, oldPhoto);
  else if (photoCol && op.opData && photoCol in op.opData && oldPhoto !== newPhoto) await removePhoto(userId, oldPhoto);
}

/** Sends queued local changes to Supabase, one local transaction at a time. */
export const upload: MutationUploader = async ({ database }) => {
  const userId = await currentUserId();
  if (!userId) return; // Signed out: keep everything queued for the next account sign-in.

  for (let tx = await database.getNextCrudTransaction(); tx; tx = await database.getNextCrudTransaction()) {
    try {
      for (const op of tx.crud) await applyEntry(userId, op);
      await tx.complete();
    } catch (e) {
      const code = (e as { code?: string })?.code;
      if (typeof code === 'string' && FATAL.some((r) => r.test(code))) {
        console.error('[sync] Dropping a change Supabase rejected for good', code, e, tx.crud);
        await tx.complete();
      } else {
        throw e; // Network or temporary error: PowerSync retries later.
      }
    }
  }
};

/** Hands PowerSync the Supabase access token; supabase-js keeps it refreshed. */
export const authenticator: Authenticator = {
  async resolveCredentials() {
    const { data, error } = await supabase.auth.getSession();
    if (error) throw error;
    if (!data.session) throw new Error('Not signed in');
    return data.session.access_token;
  },
  invalidateCredentials() {
    supabase.auth.refreshSession().catch(() => {});
  },
};

export function connectSync() {
  return db.connect({ powerSyncEndpoint: ENV.powersyncUrl, authenticator, upload });
}
