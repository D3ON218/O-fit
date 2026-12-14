import AsyncStorage from '@react-native-async-storage/async-storage';
import { PowerSyncContext, useStatus } from '@powersync/react-native';
import type { User } from '@supabase/supabase-js';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { createContext, use, useEffect, useState, type ReactNode } from 'react';

import { deletePhoto, PHOTO_DIR, photoUriOf } from '@/lib/photos';

import { connectSync, db } from './db';
import { cloudConfigured } from './env';
import { prunePhotos, startPhotoDownloads } from './photo-sync';
import { supabase } from './supabase';

/** Where Supabase sends the user after they tap the confirmation link (must be in Supabase → Auth → URL Configuration). */
export const AUTH_REDIRECT = 'ofit://auth-callback';

/**
 * Signs in with the tokens Supabase appends to the confirmation / Google link (#access_token=…&refresh_token=…).
 * Resolves to an error message when the link carries one.
 */
async function sessionFromLink(url: string | null): Promise<string | null> {
  if (!url || !url.startsWith(AUTH_REDIRECT)) return null;
  const params = new URLSearchParams(url.split('#')[1] ?? url.split('?')[1] ?? '');
  const failure = params.get('error_description');
  if (failure) return failure.replace(/\+/g, ' ');
  const access_token = params.get('access_token');
  const refresh_token = params.get('refresh_token');
  if (!access_token || !refresh_token) return null;
  const { error } = await supabase.auth.setSession({ access_token, refresh_token });
  return error?.message ?? null;
}

export type AccountUser = { id: string; email?: string; name?: string; username?: string };

export type SignUpInfo = { name: string; username: string; email: string; password: string };

function toAccountUser(u: User): AccountUser {
  const meta = u.user_metadata ?? {};
  return {
    id: u.id,
    email: u.email,
    name: meta.name ?? meta.full_name ?? undefined,
    username: meta.username ?? undefined,
  };
}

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
const SYNCED_KEY = 'ofit:synced-user';

/**
 * Decides whether to ask before uploading: only when this device hasn't synced with the account yet,
 * has profiles of its own, and the account already has profiles too.
 */
async function needsChoice(userId: string): Promise<MergeChoice | null> {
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
async function applyPlan(plan: MergePlan, choice: MergeChoice) {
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

export type SyncState = 'off' | 'connecting' | 'syncing' | 'synced' | 'error';

export type Account = {
  /** False on web or when the .env values are missing: the app runs offline only. */
  available: boolean;
  user: AccountUser | null;
  sync: SyncState;
  lastSyncedAt?: Date;
  /** Bumps when photos downloaded from the cloud land on this device. */
  photoTick: number;
  signIn: (email: string, password: string) => Promise<void>;
  /** Resolves to true when Supabase asks the user to confirm their email first. */
  signUp: (info: SignUpInfo) => Promise<boolean>;
  /** Opens Google's sign-in in the browser; creates the account the first time. Resolves to false if cancelled. */
  signInWithGoogle: () => Promise<boolean>;
  /** Number of local changes that haven't reached the cloud yet. */
  pendingChanges: () => Promise<number>;
  /** Disconnects and wipes this device's copy of the account's closet. */
  signOutAccount: () => Promise<void>;
  /** Set right after signing in when this device and the account both have profiles; sync waits for the answer. */
  mergeChoice: MergeChoice | null;
  resolveMerge: (plan: MergePlan) => Promise<void>;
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
  /** Sync starts only once we know what to do with this device's profiles. */
  const [clearedFor, setClearedFor] = useState<string | null>(null);
  const [pending, setPending] = useState<{ userId: string; choice: MergeChoice } | null>(null);

  useEffect(() => {
    if (!cloudConfigured) return;
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      const u = session?.user;
      setUser((prev) => {
        const next = u ? toAccountUser(u) : null;
        return prev?.id === next?.id && prev?.name === next?.name && prev?.username === next?.username ? prev : next;
      });
    });
    return () => data.subscription.unsubscribe();
  }, []);

  // Confirmation link from the sign-up email: opens the app and signs the user in.
  useEffect(() => {
    if (!cloudConfigured) return;
    const handle = (url: string | null) =>
      sessionFromLink(url)
        .then((failure) => failure && console.warn('[auth] link error:', failure))
        .catch(() => {});
    Linking.getInitialURL().then(handle);
    const sub = Linking.addEventListener('url', ({ url }) => handle(url));
    return () => sub.remove();
  }, []);

  // On sign-in, ask first if uploading would mix this device's profiles into an account that has its own.
  const userId = user?.id;
  const cleared = !!userId && clearedFor === userId;
  const mergeChoice = pending && pending.userId === userId ? pending.choice : null;
  useEffect(() => {
    if (!userId) return;
    let live = true;
    needsChoice(userId)
      .catch(() => null)
      .then((choice) => {
        if (!live) return;
        if (choice) setPending({ userId, choice });
        else setClearedFor(userId);
      });
    return () => {
      live = false;
    };
  }, [userId]);

  // Sync while signed in; download photos that other devices uploaded.
  useEffect(() => {
    if (!user || !cleared) return;
    AsyncStorage.setItem(SYNCED_KEY, user.id).catch(() => {});
    connectSync().catch((e) => console.error('[sync] connect failed', e));
    const stop = startPhotoDownloads(user.id, () => setPhotoTick((t) => t + 1));
    return () => stop();
  }, [user, cleared]);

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
    async signUp({ name, username, email, password }) {
      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          emailRedirectTo: AUTH_REDIRECT,
          data: { name: name.trim(), username: username.trim().toLowerCase() },
        },
      });
      if (error) throw error;
      return !data.session;
    },
    async signInWithGoogle() {
      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: AUTH_REDIRECT, skipBrowserRedirect: true },
      });
      if (error) throw error;
      const res = await WebBrowser.openAuthSessionAsync(data.url, AUTH_REDIRECT);
      if (res.type !== 'success') return false;
      const failure = await sessionFromLink(res.url);
      if (failure) throw new Error(failure);
      return true;
    },
    async pendingChanges() {
      return (await db.getUploadQueueStats()).count;
    },
    mergeChoice,
    async resolveMerge(plan) {
      if (!mergeChoice || !userId) return;
      await applyPlan(plan, mergeChoice);
      setPending(null);
      setClearedFor(userId);
    },
    async signOutAccount() {
      await AsyncStorage.removeItem(SYNCED_KEY).catch(() => {});
      setClearedFor(null);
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
