-- O-fit: closet sync (HU-14).
-- Run this in the Supabase SQL editor (or with `supabase db push`).
-- Every row belongs to the signed-in account (user_id defaults to auth.uid()),
-- so the app never has to send it and rows written offline before signing in
-- are adopted by the account that uploads them.

-- ─── Tables ────────────────────────────────────────────────────────────────

create table if not exists public.profiles (
  id text primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null,
  color text not null,
  photo_id text,
  created_at bigint not null
);

create table if not exists public.garments (
  id text primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  profile_id text references public.profiles (id) on delete cascade,
  name text not null,
  cat text not null check (cat in ('torso', 'piernas', 'calzado')),
  kind text not null,
  fill text not null,
  bg text not null,
  image_id text,
  created_at bigint not null
);

create table if not exists public.favorites (
  id text primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  profile_id text not null references public.profiles (id) on delete cascade,
  name text,
  -- JSON array of garment ids, in slab order (torso, piernas, calzado).
  item_ids text not null,
  created_at bigint not null
);

create index if not exists profiles_user_idx on public.profiles (user_id);
create index if not exists garments_user_idx on public.garments (user_id);
create index if not exists garments_profile_idx on public.garments (profile_id);
create index if not exists favorites_user_idx on public.favorites (user_id);
create index if not exists favorites_profile_idx on public.favorites (profile_id);

-- ─── Row level security: each account only sees and writes its own rows ────

alter table public.profiles enable row level security;
alter table public.garments enable row level security;
alter table public.favorites enable row level security;

do $$
declare t text;
begin
  foreach t in array array['profiles', 'garments', 'favorites'] loop
    execute format('drop policy if exists "own rows" on public.%I', t);
    execute format(
      'create policy "own rows" on public.%I for all to authenticated
         using ((select auth.uid()) = user_id)
         with check ((select auth.uid()) = user_id)', t);
  end loop;
end $$;

grant select, insert, update, delete on public.profiles, public.garments, public.favorites to authenticated;

-- ─── Storage: private bucket, one folder per account ─────────────────────

insert into storage.buckets (id, name, public)
values ('prendas', 'prendas', false)
on conflict (id) do nothing;

drop policy if exists "prendas: own folder read" on storage.objects;
drop policy if exists "prendas: own folder insert" on storage.objects;
drop policy if exists "prendas: own folder update" on storage.objects;
drop policy if exists "prendas: own folder delete" on storage.objects;

create policy "prendas: own folder read" on storage.objects for select to authenticated
  using (bucket_id = 'prendas' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "prendas: own folder insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'prendas' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "prendas: own folder update" on storage.objects for update to authenticated
  using (bucket_id = 'prendas' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "prendas: own folder delete" on storage.objects for delete to authenticated
  using (bucket_id = 'prendas' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- ─── PowerSync replication ─────────────────────────────────────────────────
-- PowerSync requires a publication named exactly "powersync".

drop publication if exists powersync;
create publication powersync for table public.profiles, public.garments, public.favorites;

-- The PowerSync service also needs a role with replication rights. Create it once,
-- by hand, with a strong password of your own (don't commit it):
--
--   create role powersync_role with replication bypassrls login password '<tu-contraseña>';
--   grant select on public.profiles, public.garments, public.favorites to powersync_role;
