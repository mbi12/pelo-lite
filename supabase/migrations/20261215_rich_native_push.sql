-- Existing installations continue to receive generic messages until updated and re-registered.
alter table public.itutor_native_push_devices
  add column if not exists rich boolean not null default false;
