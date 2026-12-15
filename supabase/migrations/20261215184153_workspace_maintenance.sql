create table public.workspace_maintenance (
  domain text primary key check (domain in ('live','test')),
  active boolean not null,
  updated_at timestamptz not null default now(),
  updated_by text not null
);

alter table public.workspace_maintenance enable row level security;
revoke all on public.workspace_maintenance from public,anon,authenticated,service_role;
grant select,insert,update on public.workspace_maintenance to service_role;
