-- Script Helper — Supabase schema
-- Run this once in your project's SQL editor (Dashboard → SQL → New query).
--
-- It creates one board per user (the whole canvas stored as JSON) and locks it
-- down with Row Level Security so each user can only ever read or write their
-- own row. The anon key shipped in the frontend is safe precisely because of
-- these policies.

create table if not exists public.boards (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  cards      jsonb       not null default '{}'::jsonb,
  edges      jsonb       not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.boards enable row level security;

-- A single policy covering select/insert/update/delete: the row's user_id must
-- match the caller's auth uid.
drop policy if exists "Users manage their own board" on public.boards;
create policy "Users manage their own board"
  on public.boards
  for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
