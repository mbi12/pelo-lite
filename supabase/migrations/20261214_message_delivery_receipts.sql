-- Delivery is acknowledged by a recipient device, not by the push provider.
create table if not exists public.itutor_message_deliveries (
  message_id text not null,
  room_id text not null,
  reader_id text not null,
  delivered_at timestamptz not null default now(),
  primary key (message_id, reader_id)
);
alter table public.itutor_message_deliveries enable row level security;
revoke all on public.itutor_message_deliveries from anon, authenticated, public;
grant all on public.itutor_message_deliveries to service_role;
