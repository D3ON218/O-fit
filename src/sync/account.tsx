import { PowerSyncContext, useStatus } from '@powersync/react-native';
import type { User } from '@supabase/supabase-js';
import { createContext, use, useEffect, useState, type ReactNode } from 'react';

import { PHOTO_DIR } from '@/lib/photos';

import { connectSync, db } from './db';
import { cloudConfigured } from './env';
import { prunePhotos, startPhotoDownloads } from './photo-sync';
import { supabase } from './supabase';

export type SyncState = 'off' | 'connecting' | 'syncing' | 'synced' | 'error';

export type Account = {
  /** False on web or when the .env values are missing: the app runs offline only. */
  available: boolean;
  user: Pick<User, 'id' | 'email'> | null;
  sync: SyncState;
  lastSyncedAt?: Date;
  /** Bumps when photos downloaded from the cloud land on this device. */
  photoTick: number;
  signIn: (email: string, password: string) => Promise<void>;
  /** Resolves to true when Supabase asks the user to confirm their email first. */
  signUp: (email: string, password: string) => Promise<boolean>;
  /** Number of local changes that haven't reached the cloud yet. */
  pendingChanges: () => Promise<number>;
  /** Disconnects and wipes this device's copy of the account's closet. */
  signOutAccount: () => Promise<void>;
};

const Ctx = createContext<Account | null>(null);

export function AccountProvider({ children }: { children: ReactNode }) {
  return (
    <PowerSyncContext value={db}>
      <AccountState>{children}</AccountState>
    </PowerSyncContext>
  );
}

function AccountState({ children }: { children: ReactNode }) {
  const status = useStatus();
  const [user, setUser] = useState<Account['user']>(null);
  const [photoTick, setPhotoTick] = useState(0);

  useEffect(() => {
    if (!cloudConfigured) return;
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      const u = session?.user;
      setUser((prev) => (prev?.id === u?.id ? prev : u ? { id: u.id, email: u.email } : null));
    });
    return () => data.subscription.unsubscribe();
  }, []);

  // Sync while signed in; download photos that other devices uploaded.
  useEffect(() => {
    if (!user) return;
    connectSync().catch((e) => console.error('[sync] connect failed', e));
    const stop = startPhotoDownloads(user.id, () => setPhotoTick((t) => t + 1));
    return () => stop();
  }, [user]);

  // Clean cached photos that nothing points to once the first sync is in.
  useEffect(() => {
    if (status.hasSynced) prunePhotos().catch(() => {});
  }, [status.hasSynced]);

  const flow = status.dataFlowStatus;
  const sync: SyncState = !user
    ? 'off'
    : flow.uploadError || flow.downloadError
      ? 'error'
      : !status.connected
        ? 'connecting'
        : flow.uploading || flow.downloading || !status.hasSynced
          ? 'syncing'
          : 'synced';

  const value: Account = {
    available: cloudConfigured,
    user,
    sync,
    lastSyncedAt: status.lastSyncedAt,
    photoTick,
    async signIn(email, password) {
      const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (error) throw error;
    },
    async signUp(email, password) {
      const { data, error } = await supabase.auth.signUp({ email: email.trim(), password });
      if (error) throw error;
      return !data.session;
    },
    async pendingChanges() {
      return (await db.getUploadQueueStats()).count;
    },
    async signOutAccount() {
      await db.disconnectAndClear();
      await supabase.auth.signOut();
      // The photos belonged to the account; don't leave them for the next person.
      try {
        if (PHOTO_DIR.exists) PHOTO_DIR.delete();
      } catch {
        // Leftovers are pruned on the next sync.
      }
      setPhotoTick((t) => t + 1);
    },
  };

  return <Ctx value={value}>{children}</Ctx>;
}

export function useAccount() {
  const a = use(Ctx);
  if (!a) throw new Error('useAccount must be used inside AccountProvider');
  return a;
}
