update public.itutor_v2_profiles
set
  pin_hash = crypt(pin, gen_salt('bf', 12)),
  password_changed_at = now(),
  must_change_password = length(pin) < 8
where pin_hash is null
  and pin is not null
  and pin <> '__secured__';

update public.itutor_v2_profiles
set pin = '__secured__'
where pin <> '__secured__';
