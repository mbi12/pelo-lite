-- The application service may append and read attendance audit events, but it
-- cannot rewrite or delete history. Database owners retain disaster-recovery
-- access outside the application path.
revoke update, delete, truncate on table public.itutor_attendance_events from service_role;
grant select, insert on table public.itutor_attendance_events to service_role;
