create table public.pro_disclosure_acknowledgements (
  privy_did text not null check (privy_did like 'did:privy:%'),
  disclosure_version text not null,
  accepted boolean not null,
  updated_at timestamptz not null default now(),
  primary key (privy_did, disclosure_version)
);

alter table public.pro_disclosure_acknowledgements enable row level security;
revoke all on public.pro_disclosure_acknowledgements from public, anon, authenticated;
grant select, insert, update on public.pro_disclosure_acknowledgements to service_role;

insert into public.pro_disclosure_acknowledgements (privy_did, disclosure_version, accepted, updated_at)
select privy_did, disclosure_version, true, max(disclosure_accepted_at)
from public.pro_checkouts
where disclosure_version is not null and disclosure_accepted_at is not null
group by privy_did, disclosure_version
on conflict (privy_did, disclosure_version) do nothing;
