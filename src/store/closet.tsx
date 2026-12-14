import AsyncStorage from '@react-native-async-storage/async-storage';
import { useQuery } from '@powersync/react-native';
import type { Href } from 'expo-router';
import { createContext, use, useEffect, useMemo, useState, type ReactNode } from 'react';

import { uid } from '@/data/catalog';
import type { Cat, Closet, FavOutfit, Garment, Kind, PendingPhoto, Prefs, Profile } from '@/data/types';
import * as repo from '@/data/closet-repository';
import type { CountRow, FavoriteRow, GarmentRow, PendingPhotoRow, ProfileRow, Row } from '@/data/closet-repository';
import { deletePhoto, photoUriOf } from '@/lib/photos';
import { useAccount } from '@/sync/account';
import { db } from '@/sync/db';
import { migrateLegacyStorage } from '@/sync/migrate';
import { PALETTE } from '@/theme';

/**
 * View-model of the closet (MVVM): screens read state and call actions through useCloset().
 * Data lives in PowerSync's SQLite database (synced to Supabase once you sign in) and is
 * read/written through src/data/closet-repository.ts. Only device settings stay in AsyncStorage.
 */
const LOCAL_KEY = 'ofit:device';

type Local = {
  current: string | null;
  prefs: Prefs;
  seenSplash: boolean;
};

const freshLocal = (): Local => ({
  current: null,
  prefs: { askProfileOnOpen: false, cameraSound: true },
  seenSplash: false,
});

type NewProfile = { name: string; photoUri?: string };

type Store = Closet & {
  ready: boolean;
  profiles: Profile[];
  profile: Profile | null;
  prefs: Prefs;
  seenSplash: boolean;
  /** Where the app should land when it starts. */
  entry: () => Href;

  createProfile: (p: NewProfile) => string;
  updateProfile: (id: string, patch: Partial<Pick<Profile, 'name' | 'photoUri'>>) => void;
  deleteProfile: (id: string) => void;
  /**
   * Moves the garments, outfits and pending photos of `ids` into `baseId` and deletes the rest.
   * `patch` renames the result or changes its photo.
   */
  mergeProfiles: (ids: string[], baseId: string, patch?: Partial<Pick<Profile, 'name' | 'photoUri'>>) => void;
  /** Garments and saved outfits per profile id. */
  counts: Record<string, { items: number; favs: number }>;
  selectProfile: (id: string) => void;
  signOut: () => void;
  setPrefs: (patch: Partial<Prefs>) => void;
  markSplashSeen: () => void;

  addItem: (g: Garment) => void;
  updateItem: (id: string, patch: Partial<Pick<Garment, 'name'>>) => void;
  removeItem: (id: string) => void;
  clearCloset: () => void;
  addFav: (items: Garment[], name?: string) => void;
  removeFav: (id: string) => void;
  addPhotos: (p: PendingPhoto[]) => void;
  dropPhoto: (id: string) => void;
};

const Ctx = createContext<Store | null>(null);

/** Writes happen in the background; the watched queries pick up the result. */
function run(p: Promise<unknown>) {
  p.catch((e) => console.error('[closet] write failed', e));
}

const toProfile = (r: Row<ProfileRow>): Profile => ({
  id: r.id,
  name: r.name ?? '',
  color: r.color ?? PALETTE[0],
  photoUri: photoUriOf(r.photo_id),
  createdAt: r.created_at ?? 0,
});

const toGarment = (r: Row<GarmentRow>): Garment => ({
  id: r.id,
  name: r.name ?? '',
  cat: (r.cat ?? 'torso') as Cat,
  kind: (r.kind ?? 'tee') as Kind,
  fill: r.fill ?? '#FFFFFF',
  bg: r.bg ?? PALETTE[0],
  imageUri: photoUriOf(r.image_id),
  createdAt: r.created_at ?? 0,
});

/**
 * Maps rows whose photo URI depends on files on disk. `tick` is part of the call so the
 * result is recomputed (also by the React Compiler) when downloaded photos arrive.
 */
function withPhotos<R, T>(rows: readonly R[], map: (r: R) => T, tick: number): T[] {
  void tick;
  return rows.map(map);
}

function parseIds(json: string | null): string[] {
  try {
    const v = JSON.parse(json ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function ClosetProvider({ children }: { children: ReactNode }) {
  const { photoTick } = useAccount();
  const [local, setLocal] = useState<Local>(freshLocal);
  const [loaded, setLoaded] = useState(false);
  /** A just-created profile, shown until the database query catches up. */
  const [justCreated, setJustCreated] = useState<Profile | null>(null);

  useEffect(() => {
    (async () => {
      try {
        await db.init();
        const migrated = await migrateLegacyStorage();
        const raw = await AsyncStorage.getItem(LOCAL_KEY);
        if (raw) setLocal({ ...freshLocal(), ...(JSON.parse(raw) as Local) });
        else if (migrated) setLocal({ ...freshLocal(), ...migrated });
      } catch (e) {
        console.error('[closet] failed to open local database', e);
      }
    })().finally(() => setLoaded(true));
  }, []);

  useEffect(() => {
    if (!loaded) return;
    AsyncStorage.setItem(LOCAL_KEY, JSON.stringify(local)).catch(() => {});
  }, [local, loaded]);

  const current = local.current ?? '';
  const profileRows = useQuery<Row<ProfileRow>>(repo.QUERIES.profiles);
  const garmentRows = useQuery<Row<GarmentRow>>(repo.QUERIES.garments, [current]);
  const favRows = useQuery<Row<FavoriteRow>>(repo.QUERIES.favorites, [current]);
  const photoRows = useQuery<Row<PendingPhotoRow>>(repo.QUERIES.pendingPhotos, [current]);
  const countRows = useQuery<CountRow>(repo.QUERIES.counts);
  const counts = useMemo(
    () => Object.fromEntries(countRows.data.map((r) => [r.profile_id, { items: r.items, favs: r.favs }])),
    [countRows.data]
  );

  // photoTick changes when photos from another device finish downloading.
  const profiles = useMemo(() => withPhotos(profileRows.data, toProfile, photoTick), [profileRows.data, photoTick]);
  const items = useMemo(() => withPhotos(garmentRows.data, toGarment, photoTick), [garmentRows.data, photoTick]);
  const favs = useMemo(() => {
    const byId = new Map(items.map((g) => [g.id, g]));
    const out: FavOutfit[] = [];
    for (const r of favRows.data) {
      const list = parseIds(r.item_ids).map((id) => byId.get(id));
      // A favorite with a missing garment can no longer be shown whole.
      if (list.length && list.every(Boolean)) {
        out.push({ id: r.id, name: r.name ?? undefined, when: r.created_at ?? 0, items: list as Garment[] });
      }
    }
    return out;
  }, [favRows.data, items]);
  const photos = useMemo<PendingPhoto[]>(
    () =>
      photoRows.data.map((r) => ({
        id: r.id,
        name: r.name ?? '',
        kind: (r.kind ?? 'tee') as Kind,
        fill: r.fill ?? '#FFFFFF',
        bg: r.bg ?? PALETTE[0],
        imageUri: r.image_uri ?? undefined,
      })),
    [photoRows.data]
  );

  const ready = loaded && !profileRows.isLoading;
  const profile =
    profiles.find((p) => p.id === local.current) ?? (justCreated?.id === local.current ? justCreated : null);

  const store: Store = {
    items,
    favs,
    photos,
    ready,
    profiles,
    profile,
    prefs: local.prefs,
    seenSplash: local.seenSplash,
    entry: () => (!profile || local.prefs.askProfileOnOpen ? '/perfiles' : '/main'),

    createProfile: ({ name, photoUri }) => {
      const id = uid('u');
      const p: Profile = { id, name, photoUri, color: PALETTE[profiles.length % PALETTE.length], createdAt: Date.now() };
      setJustCreated(p);
      setLocal((l) => ({ ...l, current: id }));
      // Garments saved before profiles existed belong to the first profile.
      run(repo.insertProfile(p, !profiles.length));
      return id;
    },
    updateProfile: (id, patch) => {
      const old = profiles.find((p) => p.id === id);
      const photoChanged = 'photoUri' in patch && patch.photoUri !== old?.photoUri;
      if (photoChanged) deletePhoto(old?.photoUri);
      run(repo.updateProfileRow(id, { name: patch.name, photoUri: photoChanged ? (patch.photoUri ?? null) : undefined }));
    },
    deleteProfile: (id) => {
      run(
        (async () => {
          const files = await repo.profileFiles(id);
          deletePhoto(profiles.find((p) => p.id === id)?.photoUri);
          files.garmentPhotoIds.forEach((g) => deletePhoto(photoUriOf(g)));
          files.pendingUris.forEach((u) => deletePhoto(u ?? undefined));
          await repo.deleteProfileRows(id);
        })()
      );
      setLocal((l) => ({ ...l, current: l.current === id ? null : l.current }));
    },
    counts,
    mergeProfiles: (ids, baseId, patch) => {
      const others = ids.filter((id) => id !== baseId);
      if (!others.length && !patch) return;
      const keepPhoto = patch && 'photoUri' in patch ? patch.photoUri : profiles.find((p) => p.id === baseId)?.photoUri;
      others.forEach((id) => {
        const photo = profiles.find((p) => p.id === id)?.photoUri;
        if (photo && photo !== keepPhoto) deletePhoto(photo);
      });
      run(repo.mergeProfileRows(others, baseId));
      if (patch) {
        const base = profiles.find((p) => p.id === baseId);
        const photoChanged = 'photoUri' in patch && patch.photoUri !== base?.photoUri;
        if (photoChanged && base?.photoUri) deletePhoto(base.photoUri);
        run(
          repo.updateProfileRow(baseId, {
            name: patch.name !== base?.name ? patch.name : undefined,
            photoUri: photoChanged ? (patch.photoUri ?? null) : undefined,
          })
        );
      }
      setLocal((l) => ({ ...l, current: l.current && others.includes(l.current) ? baseId : l.current }));
    },
    selectProfile: (id) => setLocal((l) => ({ ...l, current: id })),
    signOut: () => setLocal((l) => ({ ...l, current: null })),
    setPrefs: (patch) => setLocal((l) => ({ ...l, prefs: { ...l.prefs, ...patch } })),
    markSplashSeen: () => setLocal((l) => (l.seenSplash ? l : { ...l, seenSplash: true })),

    addItem: (g) => {
      if (!current) return;
      run(repo.insertGarment(current, g));
    },
    updateItem: (id, patch) => {
      // Saved outfits point at garments by id, so they pick up the new name on their own.
      if (patch.name !== undefined) run(repo.renameGarment(id, patch.name));
    },
    removeItem: (id) => {
      deletePhoto(items.find((i) => i.id === id)?.imageUri);
      const stale = favRows.data.filter((f) => parseIds(f.item_ids).includes(id)).map((f) => f.id);
      run(repo.deleteGarment(id, stale));
    },
    clearCloset: () => {
      if (!current) return;
      items.forEach((i) => deletePhoto(i.imageUri));
      photos.forEach((p) => deletePhoto(p.imageUri));
      run(repo.clearProfileCloset(current));
    },
    addFav: (list, name) => {
      if (!current) return;
      run(
        repo.insertFavorite(
          current,
          uid('f'),
          list.map((g) => g.id),
          name ?? null
        )
      );
    },
    removeFav: (id) => run(repo.deleteFavorite(id)),
    addPhotos: (list) => {
      if (!current) return;
      const start = photos.length;
      run(repo.insertPendingPhotos(current, list, start));
    },
    dropPhoto: (id) => run(repo.deletePendingPhoto(id)),
  };

  return <Ctx value={store}>{children}</Ctx>;
}

export function useCloset() {
  const s = use(Ctx);
  if (!s) throw new Error('useCloset must be used inside ClosetProvider');
  return s;
}
