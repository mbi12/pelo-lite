create extension if not exists pgcrypto;

alter table public.itutor_v2_profiles
  add column if not exists pin_hash text,
  add column if not exists password_changed_at timestamptz,
  add column if not exists must_change_password boolean not null default false;

alter table public.itutor_v2_profiles
  alter column pin set default '__secured__';

comment on column public.itutor_v2_profiles.pin is
  'Deprecated compatibility column. New accounts store __secured__; authentication uses pin_hash.';

create table if not exists public.itutor_v2_sessions (
  token_hash text primary key,
  user_id text not null references public.itutor_v2_profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  user_agent text not null default '',
  ip_hash text not null default ''
);

create index if not exists itutor_v2_sessions_user_id_idx
  on public.itutor_v2_sessions(user_id);
create index if not exists itutor_v2_sessions_expires_at_idx
  on public.itutor_v2_sessions(expires_at);

alter table public.itutor_v2_sessions enable row level security;
revoke all on table public.itutor_v2_sessions from anon, authenticated;
