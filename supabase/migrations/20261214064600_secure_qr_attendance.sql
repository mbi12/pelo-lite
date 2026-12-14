-- Secure, short-lived QR attendance for normal school and i-tutor lessons.
-- All writes go through the authenticated application server. Browser clients
-- never receive Supabase credentials and cannot write these tables directly.

create extension if not exists pgcrypto;

alter table public.itutor_v2_attendance
  add column if not exists attendance_type text not null default 'itutor',
  add column if not exists source text not null default 'manual',
  add column if not exists qr_checkin_id text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'itutor_v2_attendance_type_check'
      and conrelid = 'public.itutor_v2_attendance'::regclass
  ) then
    alter table public.itutor_v2_attendance
      add constraint itutor_v2_attendance_type_check
      check (attendance_type in ('school', 'itutor'));
  end if;
  if not exists (
    select 1 from pg_constraint
    where conname = 'itutor_v2_attendance_source_check'
      and conrelid = 'public.itutor_v2_attendance'::regclass
  ) then
    alter table public.itutor_v2_attendance
      add constraint itutor_v2_attendance_source_check
      check (source in ('manual', 'qr'));
  end if;
end $$;

create unique index if not exists itutor_v2_attendance_qr_checkin_uidx
  on public.itutor_v2_attendance(qr_checkin_id)
  where qr_checkin_id is not null;

create table if not exists public.itutor_attendance_sessions (
  id text primary key,
  attendance_type text not null check (attendance_type in ('school', 'itutor')),
  title text not null check (char_length(title) between 1 and 160),
  subject text not null default '',
  class_name text not null default '',
  location_hint text not null default '',
  host_id text not null references public.itutor_v2_profiles(id) on delete restrict,
  host_name text not null,
  status text not null default 'open' check (status in ('open', 'closed')),
  challenge_version integer not null default 0 check (challenge_version >= 0),
  current_challenge_id text,
  scheduled_for timestamptz,
  opened_at timestamptz not null default now(),
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.itutor_attendance_challenges (
  id text primary key,
  session_id text not null references public.itutor_attendance_sessions(id) on delete cascade,
  version integer not null check (version > 0),
  token_hash text not null unique check (char_length(token_hash) = 64),
  issued_at timestamptz not null default now(),
  expires_at timestamptz not null,
  superseded_at timestamptz,
  created_by text not null references public.itutor_v2_profiles(id) on delete restrict,
  unique (session_id, version),
  check (expires_at > issued_at)
);

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'itutor_attendance_sessions_current_challenge_fkey'
      and conrelid = 'public.itutor_attendance_sessions'::regclass
  ) then
    alter table public.itutor_attendance_sessions
      add constraint itutor_attendance_sessions_current_challenge_fkey
      foreign key (current_challenge_id)
      references public.itutor_attendance_challenges(id)
      on delete set null
      deferrable initially deferred;
  end if;
end $$;

create table if not exists public.itutor_attendance_checkins (
  id text primary key,
  session_id text not null references public.itutor_attendance_sessions(id) on delete cascade,
  challenge_id text not null references public.itutor_attendance_challenges(id) on delete restrict,
  learner_id text not null references public.itutor_v2_profiles(id) on delete restrict,
  learner_name text not null,
  status text not null default 'pending' check (status in ('pending', 'confirmed', 'rejected')),
  scanned_at timestamptz not null default now(),
  decided_at timestamptz,
  decided_by text references public.itutor_v2_profiles(id) on delete restrict,
  decided_by_name text not null default '',
  verification_note text not null default '',
  scan_ip_hash text not null default '',
  scan_user_agent_hash text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (session_id, learner_id)
);

create table if not exists public.itutor_attendance_events (
  id text primary key,
  session_id text references public.itutor_attendance_sessions(id) on delete cascade,
  checkin_id text references public.itutor_attendance_checkins(id) on delete set null,
  challenge_id text references public.itutor_attendance_challenges(id) on delete set null,
  actor_id text references public.itutor_v2_profiles(id) on delete set null,
  event_type text not null check (event_type in (
    'session_opened', 'challenge_rotated', 'scan_accepted', 'scan_rejected',
    'presence_confirmed', 'presence_rejected', 'session_closed'
  )),
  reason text not null default '',
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists itutor_attendance_sessions_host_idx
  on public.itutor_attendance_sessions(host_id, created_at desc);
create index if not exists itutor_attendance_sessions_status_idx
  on public.itutor_attendance_sessions(status, created_at desc);
create index if not exists itutor_attendance_challenges_session_idx
  on public.itutor_attendance_challenges(session_id, version desc);
create index if not exists itutor_attendance_challenges_expiry_idx
  on public.itutor_attendance_challenges(expires_at);
create index if not exists itutor_attendance_checkins_learner_idx
  on public.itutor_attendance_checkins(learner_id, scanned_at desc);
create index if not exists itutor_attendance_checkins_session_idx
  on public.itutor_attendance_checkins(session_id, scanned_at desc);
create index if not exists itutor_attendance_events_session_idx
  on public.itutor_attendance_events(session_id, created_at desc);
create index if not exists itutor_attendance_events_actor_idx
  on public.itutor_attendance_events(actor_id, created_at desc);

alter table public.itutor_attendance_sessions enable row level security;
alter table public.itutor_attendance_challenges enable row level security;
alter table public.itutor_attendance_checkins enable row level security;
alter table public.itutor_attendance_events enable row level security;

revoke all on table public.itutor_attendance_sessions from anon, authenticated;
revoke all on table public.itutor_attendance_challenges from anon, authenticated;
revoke all on table public.itutor_attendance_checkins from anon, authenticated;
revoke all on table public.itutor_attendance_events from anon, authenticated;

-- Rotate atomically. An existing challenge with more than five seconds left is
-- returned so duplicate host polling cannot invalidate the currently displayed QR.
create or replace function public.itutor_rotate_attendance_challenge(
  p_session_id text,
  p_actor_id text,
  p_challenge_id text,
  p_token_hash text,
  p_expires_at timestamptz
)
returns table (
  id text,
  session_id text,
  version integer,
  issued_at timestamptz,
  expires_at timestamptz
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_session public.itutor_attendance_sessions%rowtype;
  v_challenge public.itutor_attendance_challenges%rowtype;
  v_actor_role text;
begin
  select role into v_actor_role
  from public.itutor_v2_profiles
  where itutor_v2_profiles.id = p_actor_id and status = 'active';

  if v_actor_role is null or v_actor_role not in ('teacher', 'admissions', 'admin') then
    raise exception 'ATTENDANCE_STAFF_REQUIRED';
  end if;

  select * into v_session
  from public.itutor_attendance_sessions
  where itutor_attendance_sessions.id = p_session_id
  for update;

  if not found then raise exception 'ATTENDANCE_SESSION_NOT_FOUND'; end if;
  if v_session.status <> 'open' then raise exception 'ATTENDANCE_SESSION_CLOSED'; end if;
  if v_session.host_id <> p_actor_id then raise exception 'ATTENDANCE_HOST_REQUIRED'; end if;

  if v_session.current_challenge_id is not null then
    select * into v_challenge
    from public.itutor_attendance_challenges
    where itutor_attendance_challenges.id = v_session.current_challenge_id;

    if found
       and v_challenge.superseded_at is null
       and v_challenge.expires_at > clock_timestamp() + interval '5 seconds' then
      return query select v_challenge.id, v_challenge.session_id, v_challenge.version,
                          v_challenge.issued_at, v_challenge.expires_at;
      return;
    end if;

    update public.itutor_attendance_challenges
      set superseded_at = coalesce(superseded_at, clock_timestamp())
      where itutor_attendance_challenges.id = v_session.current_challenge_id;
  end if;

  if p_expires_at <= clock_timestamp() + interval '8 seconds'
     or p_expires_at > clock_timestamp() + interval '30 seconds'
     or char_length(p_token_hash) <> 64 then
    raise exception 'ATTENDANCE_CHALLENGE_INVALID';
  end if;

  insert into public.itutor_attendance_challenges (
    id, session_id, version, token_hash, issued_at, expires_at, created_by
  ) values (
    p_challenge_id, p_session_id, v_session.challenge_version + 1,
    p_token_hash, clock_timestamp(), p_expires_at, p_actor_id
  ) returning * into v_challenge;

  update public.itutor_attendance_sessions
    set current_challenge_id = v_challenge.id,
        challenge_version = v_challenge.version,
        updated_at = clock_timestamp()
    where itutor_attendance_sessions.id = p_session_id;

  insert into public.itutor_attendance_events (
    id, session_id, challenge_id, actor_id, event_type, details
  ) values (
    'ate-' || gen_random_uuid()::text, p_session_id, v_challenge.id, p_actor_id,
    'challenge_rotated', jsonb_build_object('version', v_challenge.version, 'expires_at', v_challenge.expires_at)
  );

  return query select v_challenge.id, v_challenge.session_id, v_challenge.version,
                      v_challenge.issued_at, v_challenge.expires_at;
end;
$$;

-- Validate the current challenge and enforce one check-in per learner/session in
-- the same transaction. A copied, expired, superseded or replayed token fails.
create or replace function public.itutor_record_attendance_checkin(
  p_checkin_id text,
  p_session_id text,
  p_challenge_id text,
  p_token_hash text,
  p_learner_id text,
  p_ip_hash text default '',
  p_user_agent_hash text default ''
)
returns setof public.itutor_attendance_checkins
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_session public.itutor_attendance_sessions%rowtype;
  v_challenge public.itutor_attendance_challenges%rowtype;
  v_learner public.itutor_v2_profiles%rowtype;
  v_checkin public.itutor_attendance_checkins%rowtype;
begin
  select * into v_session
  from public.itutor_attendance_sessions
  where itutor_attendance_sessions.id = p_session_id
  for update;

  if not found then raise exception 'ATTENDANCE_SESSION_NOT_FOUND'; end if;
  if v_session.status <> 'open' then raise exception 'ATTENDANCE_SESSION_CLOSED'; end if;
  if v_session.current_challenge_id is distinct from p_challenge_id then
    raise exception 'ATTENDANCE_QR_SUPERSEDED';
  end if;

  select * into v_challenge
  from public.itutor_attendance_challenges
  where itutor_attendance_challenges.id = p_challenge_id
    and session_id = p_session_id
  for update;

  if not found or v_challenge.token_hash <> p_token_hash then
    raise exception 'ATTENDANCE_QR_INVALID';
  end if;
  if v_challenge.superseded_at is not null then raise exception 'ATTENDANCE_QR_SUPERSEDED'; end if;
  if v_challenge.expires_at <= clock_timestamp() then raise exception 'ATTENDANCE_QR_EXPIRED'; end if;

  select * into v_learner
  from public.itutor_v2_profiles
  where itutor_v2_profiles.id = p_learner_id
    and role = 'student'
    and status = 'active';
  if not found then raise exception 'ATTENDANCE_LEARNER_REQUIRED'; end if;

  if exists (
    select 1 from public.itutor_attendance_checkins
    where session_id = p_session_id and learner_id = p_learner_id
  ) then
    raise exception 'ATTENDANCE_ALREADY_CHECKED_IN';
  end if;

  insert into public.itutor_attendance_checkins (
    id, session_id, challenge_id, learner_id, learner_name, status,
    scanned_at, scan_ip_hash, scan_user_agent_hash
  ) values (
    p_checkin_id, p_session_id, p_challenge_id, p_learner_id, v_learner.name,
    'pending', clock_timestamp(), left(coalesce(p_ip_hash, ''), 64),
    left(coalesce(p_user_agent_hash, ''), 64)
  ) returning * into v_checkin;

  insert into public.itutor_attendance_events (
    id, session_id, checkin_id, challenge_id, actor_id, event_type, details
  ) values (
    'ate-' || gen_random_uuid()::text, p_session_id, v_checkin.id, p_challenge_id,
    p_learner_id, 'scan_accepted', jsonb_build_object('status', 'pending')
  );

  return next v_checkin;
end;
$$;

-- Staff confirmation is deliberately separate from scanning: the scan is saved
-- immediately as pending, but only an authorised person who sees the learner can
-- mark physical presence. Confirmed records are mirrored into the established
-- attendance table so progress reports continue to work.
create or replace function public.itutor_decide_attendance_checkin(
  p_checkin_id text,
  p_actor_id text,
  p_decision text,
  p_note text default ''
)
returns setof public.itutor_attendance_checkins
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_checkin public.itutor_attendance_checkins%rowtype;
  v_session public.itutor_attendance_sessions%rowtype;
  v_actor public.itutor_v2_profiles%rowtype;
  v_new_status text;
begin
  if p_decision not in ('confirmed', 'rejected') then
    raise exception 'ATTENDANCE_DECISION_INVALID';
  end if;

  select * into v_actor
  from public.itutor_v2_profiles
  where itutor_v2_profiles.id = p_actor_id
    and role in ('teacher', 'admissions', 'admin')
    and status = 'active';
  if not found then raise exception 'ATTENDANCE_STAFF_REQUIRED'; end if;

  select * into v_checkin
  from public.itutor_attendance_checkins
  where itutor_attendance_checkins.id = p_checkin_id
  for update;
  if not found then raise exception 'ATTENDANCE_CHECKIN_NOT_FOUND'; end if;

  select * into v_session
  from public.itutor_attendance_sessions
  where itutor_attendance_sessions.id = v_checkin.session_id;

  if v_actor.role = 'teacher' and v_session.host_id <> p_actor_id then
    raise exception 'ATTENDANCE_HOST_REQUIRED';
  end if;

  v_new_status := p_decision;
  update public.itutor_attendance_checkins
    set status = v_new_status,
        decided_at = clock_timestamp(),
        decided_by = p_actor_id,
        decided_by_name = v_actor.name,
        verification_note = left(coalesce(p_note, ''), 500),
        updated_at = clock_timestamp()
    where itutor_attendance_checkins.id = p_checkin_id
    returning * into v_checkin;

  if v_new_status = 'confirmed' then
    insert into public.itutor_v2_attendance (
      id, session_date, subject, student_id, student_name, status,
      teacher_name, lesson_note, attendance_type, source, qr_checkin_id
    ) values (
      'qr-' || v_checkin.id,
      to_char(clock_timestamp() at time zone 'Africa/Gaborone', 'YYYY-MM-DD'),
      coalesce(nullif(v_session.subject, ''), v_session.title),
      v_checkin.learner_id,
      v_checkin.learner_name,
      'present',
      v_actor.name,
      'Verified QR check-in · ' || v_session.title,
      v_session.attendance_type,
      'qr',
      v_checkin.id
    )
    on conflict (id) do update set
      status = excluded.status,
      teacher_name = excluded.teacher_name,
      lesson_note = excluded.lesson_note,
      attendance_type = excluded.attendance_type,
      source = excluded.source,
      qr_checkin_id = excluded.qr_checkin_id;
  else
    delete from public.itutor_v2_attendance where qr_checkin_id = v_checkin.id;
  end if;

  insert into public.itutor_attendance_events (
    id, session_id, checkin_id, challenge_id, actor_id, event_type, reason, details
  ) values (
    'ate-' || gen_random_uuid()::text,
    v_checkin.session_id,
    v_checkin.id,
    v_checkin.challenge_id,
    p_actor_id,
    case when v_new_status = 'confirmed' then 'presence_confirmed' else 'presence_rejected' end,
    left(coalesce(p_note, ''), 500),
    jsonb_build_object('decision', v_new_status)
  );

  return next v_checkin;
end;
$$;

create or replace function public.itutor_close_attendance_session(
  p_session_id text,
  p_actor_id text
)
returns setof public.itutor_attendance_sessions
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_session public.itutor_attendance_sessions%rowtype;
  v_actor_role text;
begin
  select role into v_actor_role
  from public.itutor_v2_profiles
  where itutor_v2_profiles.id = p_actor_id and status = 'active';
  if v_actor_role is null or v_actor_role not in ('teacher', 'admissions', 'admin') then
    raise exception 'ATTENDANCE_STAFF_REQUIRED';
  end if;

  select * into v_session
  from public.itutor_attendance_sessions
  where itutor_attendance_sessions.id = p_session_id
  for update;
  if not found then raise exception 'ATTENDANCE_SESSION_NOT_FOUND'; end if;
  if v_actor_role = 'teacher' and v_session.host_id <> p_actor_id then
    raise exception 'ATTENDANCE_HOST_REQUIRED';
  end if;

  if v_session.current_challenge_id is not null then
    update public.itutor_attendance_challenges
      set superseded_at = coalesce(superseded_at, clock_timestamp())
      where id = v_session.current_challenge_id;
  end if;

  update public.itutor_attendance_sessions
    set status = 'closed', closed_at = coalesce(closed_at, clock_timestamp()),
        current_challenge_id = null, updated_at = clock_timestamp()
    where id = p_session_id
    returning * into v_session;

  insert into public.itutor_attendance_events (
    id, session_id, actor_id, event_type, details
  ) values (
    'ate-' || gen_random_uuid()::text, p_session_id, p_actor_id,
    'session_closed', jsonb_build_object('confirmed_count', (
      select count(*) from public.itutor_attendance_checkins
      where session_id = p_session_id and status = 'confirmed'
    ))
  );

  return next v_session;
end;
$$;

revoke all on function public.itutor_rotate_attendance_challenge(text, text, text, text, timestamptz) from public, anon, authenticated;
revoke all on function public.itutor_record_attendance_checkin(text, text, text, text, text, text, text) from public, anon, authenticated;
revoke all on function public.itutor_decide_attendance_checkin(text, text, text, text) from public, anon, authenticated;
revoke all on function public.itutor_close_attendance_session(text, text) from public, anon, authenticated;

grant execute on function public.itutor_rotate_attendance_challenge(text, text, text, text, timestamptz) to service_role;
grant execute on function public.itutor_record_attendance_checkin(text, text, text, text, text, text, text) to service_role;
grant execute on function public.itutor_decide_attendance_checkin(text, text, text, text) to service_role;
grant execute on function public.itutor_close_attendance_session(text, text) to service_role;

comment on table public.itutor_attendance_sessions is
  'Distinct normal-school and i-tutor attendance windows hosted by authorised staff.';
comment on table public.itutor_attendance_challenges is
  'Short-lived, superseded QR challenges. Only hashes are stored.';
comment on table public.itutor_attendance_checkins is
  'Authenticated learner scans. Pending scans require in-person staff confirmation.';
comment on table public.itutor_attendance_events is
  'Append-only attendance security and decision audit trail.';
