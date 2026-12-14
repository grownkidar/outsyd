alter table public.promoter_profiles add column avatar_object text;

alter table public.pro_premium_access_grants
  add column plan text not null default 'premium' check (plan in ('basic','premium')),
  add column skip_identity_verification boolean not null default true;

create or replace function public.outsyd_pro_plan(p_did text,p_domain text)
returns text language sql stable security invoker set search_path='' as $$
  select candidate.plan from (
    select plan from public.pro_premium_access_grants where privy_did=p_did and domain=p_domain
      and revoked_at is null and expires_at>now()
    union all
    select plan from public.pro_memberships where privy_did=p_did and domain=p_domain and paid_until>now()
  ) candidate
  where not exists (select from public.member_settings where privy_did=p_did and deactivated_at is not null)
  order by (candidate.plan='premium') desc limit 1
$$;

create or replace function public.outsyd_promoter_badge(p_did text,p_domain text)
returns text language sql stable security invoker set search_path='' as $$
  select case
    when p_domain='live' and exists(select from public.promoter_identity_cases c where c.privy_did=p_did and c.domain='live'
      and c.provider='prembly' and c.mode='live' and c.status='verified' and c.revoked_at is null)
      then 'verified_' || access.plan
    when p_domain='live' and exists(select from public.promoter_identity_cases c where c.privy_did=p_did and c.domain='live'
      and c.provider='prembly' and c.mode='live' and c.status='revoked') then null
    when exists(select from public.pro_premium_access_grants g where g.privy_did=p_did and g.domain=p_domain
      and g.plan=access.plan and g.skip_identity_verification and g.revoked_at is null and g.expires_at>now())
      then 'waived_' || access.plan
    when r.phase='early_access' or d.deadline>=coalesce(r.paused_at,now()) then 'early_access_' || access.plan
  end
  from public.promoter_verification_rollout r cross join lateral (select public.outsyd_pro_plan(p_did,p_domain) as plan) access
    left join public.promoter_verification_deadlines d on d.privy_did=p_did and d.domain=p_domain
  where access.plan in ('basic','premium') and public.outsyd_organizer_approved(p_did,p_domain)
$$;

create function public.outsyd_save_promoter_profile(p_did text,p_domain text,p_slug text,p_details jsonb)
returns text language plpgsql security invoker set search_path='' as $$
declare profile_slug text;
begin
  if coalesce(public.outsyd_promoter_plan(p_did,p_domain),'') not in ('basic','premium') then
    raise exception 'This feature requires a paid Outsyd Pro plan.';
  end if;
  update public.promoter_registrations set organizer_details=organizer_details || (p_details-'city')
    where privy_did=p_did and domain=p_domain and submitted_at is not null and organizer_status='approved';
  if not found then raise exception 'Complete promoter registration before editing your profile.'; end if;

  insert into public.promoter_profiles(privy_did,slug,name,city,bio,is_public)
    values(p_did,p_slug,p_details->>'name',p_details->>'city',p_details->>'description',true)
    on conflict(privy_did) do update set name=excluded.name,city=excluded.city,bio=excluded.bio,is_public=true
    returning slug into profile_slug;
  return profile_slug;
end
$$;

create or replace function public.outsyd_public_promoter_events_v2(p_events uuid[])
returns table(event_id uuid,slug text,name text,badge text,premium boolean,featured boolean,restricted boolean)
language sql stable security invoker set search_path='' as $$
  select e.id, case when approved.ok and p.is_public then p.slug end,
    case when approved.ok and p.is_public then p.name end,
    case when p.is_public then public.outsyd_promoter_badge(e.promoter_did,environment.domain) end,
    coalesce(access.plan='premium',false),coalesce(approved.ok and access.plan='premium' and e.promoter_featured,false), public.outsyd_promoter_restricted(e.promoter_did,environment.domain)
  from public.events e join public.promoter_profiles p on p.privy_did=e.promoter_did
  cross join lateral (select case when e.is_test then 'test' else 'live' end as domain) environment
  cross join lateral (select public.outsyd_pro_plan(e.promoter_did,environment.domain) as plan) access
  cross join lateral (select public.outsyd_organizer_approved(e.promoter_did,environment.domain) as ok) approved
  where e.id=any(p_events) and e.published
$$;

create function public.outsyd_public_promoter_events_v3(p_events uuid[])
returns table(event_id uuid,slug text,name text,badge text,premium boolean,featured boolean,restricted boolean,avatar_object text)
language sql stable security invoker set search_path='' as $$
  select link.event_id,link.slug,link.name,link.badge,link.premium,link.featured,link.restricted,p.avatar_object
  from public.outsyd_public_promoter_events_v2(p_events) link
  left join public.promoter_profiles p on p.slug=link.slug and p.is_public
$$;

revoke execute on function public.outsyd_save_promoter_profile(text,text,text,jsonb),
  public.outsyd_public_promoter_events_v3(uuid[]) from public, anon, authenticated;
grant execute on function public.outsyd_save_promoter_profile(text,text,text,jsonb),
  public.outsyd_public_promoter_events_v3(uuid[]) to service_role;
