create table public.promoter_activation_links (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null unique references public.events(id) on delete cascade
);

alter table public.promoter_activation_links enable row level security;
revoke all on table public.promoter_activation_links from public,anon,authenticated;
grant select,insert on table public.promoter_activation_links to service_role;

create function public.outsyd_scan_link_event(p_actor text,p_link uuid,p_domain text)
returns table(id uuid,title text)
language sql stable security invoker set search_path='' as $$
  select e.id,e.title
  from public.promoter_activation_links l
  join public.events e on e.id=l.event_id
  cross join lateral (
    select public.outsyd_promoter_plan(e.promoter_did,p_domain) as plan
  ) allowed
  where l.id=p_link and ((p_domain='test' and e.is_test) or (p_domain='live' and not e.is_test))
    and (e.promoter_did=p_actor and allowed.plan in ('basic','premium')
      or allowed.plan='premium' and exists (
        select from public.promoter_team where event_id=e.id and member_did=p_actor
      ));
$$;

revoke execute on function public.outsyd_scan_link_event(text,uuid,text) from public,anon,authenticated;
grant execute on function public.outsyd_scan_link_event(text,uuid,text) to service_role;
