create table public.profiles (
  privy_did text primary key check (privy_did like 'did:privy:%'),
  details jsonb not null check (
    jsonb_typeof(details) = 'object'
    and coalesce(char_length(details->>'fullName'),0) between 2 and 120
    and coalesce(details->>'phone','') ~ '^\+[1-9][0-9]{7,14}$'
  ),
  avatar text check (avatar is null or (char_length(avatar) <= 120032 and avatar like 'data:image/webp;base64,%')),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;
revoke all on public.profiles from public, anon, authenticated;
grant select, insert, update on public.profiles to service_role;
