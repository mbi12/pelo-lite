-- Per-member group controls: leaving and muting never alter another member's view.
alter table public.itutor_v2_rooms
  add column if not exists created_by_id text,
  add column if not exists left_user_ids jsonb not null default '[]'::jsonb,
  add column if not exists muted_user_ids jsonb not null default '[]'::jsonb;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'itutor_v2_rooms_left_user_ids_is_array'
      and conrelid = 'public.itutor_v2_rooms'::regclass
  ) then
    alter table public.itutor_v2_rooms
      add constraint itutor_v2_rooms_left_user_ids_is_array
      check (jsonb_typeof(left_user_ids) = 'array') not valid;
  end if;
  if not exists (
    select 1 from pg_constraint
    where conname = 'itutor_v2_rooms_muted_user_ids_is_array'
      and conrelid = 'public.itutor_v2_rooms'::regclass
  ) then
    alter table public.itutor_v2_rooms
      add constraint itutor_v2_rooms_muted_user_ids_is_array
      check (jsonb_typeof(muted_user_ids) = 'array') not valid;
  end if;
end $$;
