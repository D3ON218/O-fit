-- O-fit Cloud: account name and unique username.
-- Run this in the Supabase SQL editor after 20261213000000_closet_sync.sql.
-- The app sends name/username as sign-up metadata; this trigger copies them into
-- public.accounts, where the username must be unique. A taken username makes the
-- sign-up fail ("Database error saving new user"), which the app reports as such.
-- Google sign-ups get their name from Google and no username.

create table if not exists public.accounts (
  id uuid primary key references auth.users (id) on delete cascade,
  name text,
  username text unique check (username ~ '^[a-z0-9._]{3,20}$'),
  created_at timestamptz not null default now()
);

alter table public.accounts enable row level security;

drop policy if exists "accounts: read own" on public.accounts;
create policy "accounts: read own" on public.accounts
  for select to authenticated using (id = auth.uid());

grant select on public.accounts to authenticated;

create or replace function public.handle_new_account()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.accounts (id, name, username)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'name', new.raw_user_meta_data ->> 'full_name'),
    nullif(lower(new.raw_user_meta_data ->> 'username'), '')
  );
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_account();
