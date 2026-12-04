-- Consilium: the one table the server needs in Supabase.
-- Paste this into Supabase → SQL Editor → New query, then press Run. Once is enough.
create table if not exists public.kv (
  col        text        not null,   -- what it is: users, boards, sessions, ...
  id         text        not null,
  data       jsonb       not null,
  updated_at timestamptz not null default now(),
  primary key (col, id)
);

-- Lock the table: with row level security on and no policies, only the
-- server (which uses the secret service key) can read or write it.
alter table public.kv enable row level security;
