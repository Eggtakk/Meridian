-- Meridian cloud sync schema.
-- Run this once in your Supabase project: SQL Editor -> New query -> paste -> Run.

create table if not exists public.user_data (
  user_id uuid primary key references auth.users (id) on delete cascade,
  events jsonb not null default '[]'::jsonb,
  categories jsonb not null default '[]'::jsonb,
  dark_mode boolean not null default false,
  notifs_enabled boolean not null default true,
  updated_at timestamptz not null default now()
);

alter table public.user_data enable row level security;

-- Each signed-in user may only ever read or write their own single row.
create policy "Users can view own data"
  on public.user_data for select
  using (auth.uid() = user_id);

create policy "Users can insert own data"
  on public.user_data for insert
  with check (auth.uid() = user_id);

create policy "Users can update own data"
  on public.user_data for update
  using (auth.uid() = user_id);
