-- Receipts are accessed only by the authenticated application server.
create table if not exists public.itutor_message_reads (
  message_id text not null,
  room_id text not null,
  reader_id text not null,
  read_at timestamptz not null default now(),
  primary key (message_id, reader_id)
);
create index if not exists itutor_message_reads_room on public.itutor_message_reads(room_id);
alter table public.itutor_message_reads enable row level security;
revoke all on public.itutor_message_reads from anon, authenticated, public;
grant all on public.itutor_message_reads to service_role;
