import { column, Schema, Table } from '@powersync/react-native';

/**
 * Local SQLite schema. `profiles`, `garments` and `favorites` mirror the Supabase tables
 * (supabase/migrations) and sync through PowerSync; `pending_photos` stays on this device.
 * PowerSync adds the `id` column itself.
 */
const profiles = new Table(
  {
    name: column.text,
    color: column.text,
    photo_id: column.text,
    created_at: column.integer,
  },
  // The uploader needs the old photo to delete it from storage.
  { trackPrevious: { columns: ['photo_id'] } }
);

const garments = new Table(
  {
    profile_id: column.text,
    name: column.text,
    cat: column.text,
    kind: column.text,
    fill: column.text,
    bg: column.text,
    image_id: column.text,
    created_at: column.integer,
  },
  { indexes: { by_profile: ['profile_id'] }, trackPrevious: { columns: ['image_id'] } }
);

const favorites = new Table(
  {
    profile_id: column.text,
    name: column.text,
    /** JSON array of garment ids. */
    item_ids: column.text,
    created_at: column.integer,
  },
  { indexes: { by_profile: ['profile_id'] } }
);

/** Photos waiting to be sorted in the Selector: a per-device inbox, never uploaded. */
const pending_photos = new Table(
  {
    profile_id: column.text,
    name: column.text,
    kind: column.text,
    fill: column.text,
    bg: column.text,
    image_uri: column.text,
    position: column.integer,
  },
  { localOnly: true, indexes: { by_profile: ['profile_id'] } }
);

export const AppSchema = new Schema({ profiles, garments, favorites, pending_photos });

export type Database = (typeof AppSchema)['types'];
export type ProfileRow = Database['profiles'];
export type GarmentRow = Database['garments'];
export type FavoriteRow = Database['favorites'];
export type PendingPhotoRow = Database['pending_photos'];
