create table public.web_push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  domain text not null check (domain in ('test','live')),
  privy_did text not null,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  home_city text,
  subscribed_at timestamptz not null default now(),
  next_check_at timestamptz not null default now()
);

create index web_push_subscriptions_due on public.web_push_subscriptions (domain,next_check_at,id);

create table public.web_push_deliveries (
  subscription_id uuid not null references public.web_push_subscriptions on delete cascade,
  notice_id text not null,
  created_at timestamptz not null default now(),
  primary key (subscription_id,notice_id)
);

create index web_push_deliveries_created on public.web_push_deliveries (created_at);

alter table public.web_push_subscriptions enable row level security;
alter table public.web_push_deliveries enable row level security;
revoke all on public.web_push_subscriptions,public.web_push_deliveries from public,anon,authenticated,service_role;
grant select,insert,update,delete on public.web_push_subscriptions,public.web_push_deliveries to service_role;

create function public.outsyd_bind_web_push(p_domain text,p_did text,p_endpoint text,p_p256dh text,p_auth text,p_city text)
returns boolean language sql set search_path = '' as $$
  with bound as (
    insert into public.web_push_subscriptions as subscriptions (domain,privy_did,endpoint,p256dh,auth,home_city)
    values (p_domain,p_did,p_endpoint,p_p256dh,p_auth,p_city)
    on conflict (endpoint) do update set p256dh=excluded.p256dh,auth=excluded.auth,
      home_city=coalesce(excluded.home_city,subscriptions.home_city)
    where subscriptions.domain=excluded.domain and subscriptions.privy_did=excluded.privy_did
    returning id
  )
  select exists (select from bound);
$$;

create function public.outsyd_claim_web_push(p_domain text,p_limit int)
returns setof public.web_push_subscriptions language sql set search_path = '' as $$
  with due as (
    select id from public.web_push_subscriptions
    where domain=p_domain and next_check_at<=now()
    order by next_check_at,id for update skip locked limit least(greatest(p_limit,0),50)
  )
  update public.web_push_subscriptions s set next_check_at=now()+interval '1 minute'
  from due where s.id=due.id returning s.*;
$$;

revoke all on function public.outsyd_bind_web_push(text,text,text,text,text,text),public.outsyd_claim_web_push(text,int)
  from public,anon,authenticated,service_role;
grant execute on function public.outsyd_bind_web_push(text,text,text,text,text,text),public.outsyd_claim_web_push(text,int)
  to service_role;
