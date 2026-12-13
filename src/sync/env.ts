/**
 * Cloud settings, read from EXPO_PUBLIC_* variables (see .env.example).
 * When any is missing the app keeps working fully offline and hides sign-in.
 */
export const ENV = {
  supabaseUrl: process.env.EXPO_PUBLIC_SUPABASE_URL ?? '',
  supabaseKey: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '',
  powersyncUrl: process.env.EXPO_PUBLIC_POWERSYNC_URL ?? '',
};

export const cloudConfigured = !!(ENV.supabaseUrl && ENV.supabaseKey && ENV.powersyncUrl);

/** Private bucket that holds garment and profile photos, one folder per account. */
export const PHOTO_BUCKET = 'prendas';
