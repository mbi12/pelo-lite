-- Keep the service-role application path on the minimum table privileges.
-- State transitions occur in the audited SECURITY DEFINER functions.
revoke all on table public.itutor_attendance_sessions from service_role;
revoke all on table public.itutor_attendance_challenges from service_role;
revoke all on table public.itutor_attendance_checkins from service_role;
revoke all on table public.itutor_attendance_events from service_role;

grant select, insert on table public.itutor_attendance_sessions to service_role;
grant select on table public.itutor_attendance_challenges to service_role;
grant select on table public.itutor_attendance_checkins to service_role;
grant select, insert on table public.itutor_attendance_events to service_role;
