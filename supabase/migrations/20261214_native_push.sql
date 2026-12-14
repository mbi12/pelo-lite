-- FCM tokens and device capabilities are server-only; never expose via client roles.
create table if not exists public.itutor_native_push_devices (
  token_hash text primary key,
  user_id text not null,
  fcm_token text not null,
  capability_hash text not null,
  sound boolean not null default true,
  updated_at timestamptz not null default now()
);
create index if not exists itutor_native_push_devices_user on public.itutor_native_push_devices(user_id);
alter table public.itutor_native_push_devices enable row level security;
revoke all on public.itutor_native_push_devices from anon, authenticated, public;
grant all on public.itutor_native_push_devices to service_role;

create table if not exists public.itutor_native_push_deliveries (
  message_id text not null,
  token_hash text not null references public.itutor_native_push_devices(token_hash) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (message_id, token_hash)
);
alter table public.itutor_native_push_deliveries enable row level security;
revoke all on public.itutor_native_push_deliveries from anon, authenticated, public;
grant all on public.itutor_native_push_deliveries to service_role;
