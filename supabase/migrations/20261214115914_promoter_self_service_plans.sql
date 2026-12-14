alter table public.events add column promoter_free_listing boolean not null default false;
alter table public.events add constraint free_promoter_events_without_rating
  check (not promoter_free_listing or rating is null);

-- Preserve existing Free selections and account restrictions. Previously submitted applications can continue.
update public.promoter_registrations
  set organizer_status='approved', review_note=null
  where submitted_at is not null and organizer_status in ('pending_review','additional_information_required');

update public.promoter_profiles p set is_public=true,
  name=coalesce(r.organizer_details->>'name',p.name),bio=coalesce(r.organizer_details->>'description',p.bio)
from (
  select distinct on (privy_did) privy_did,organizer_details from public.promoter_registrations
  where submitted_at is not null and organizer_status='approved'
  order by privy_did, case when domain='live' then 0 else 1 end
) r where p.privy_did=r.privy_did and not p.is_public;

create or replace function public.outsyd_submit_organizer(p_did text,p_domain text,p_slug text,p_city text,p_details jsonb)
returns void language plpgsql security invoker set search_path='' as $$
begin
  insert into public.promoter_registrations(privy_did,domain,attempt_id,organizer_details,submitted_at,organizer_status)
    values(p_did,p_domain,gen_random_uuid(),p_details,now(),'approved')
  on conflict(privy_did,domain) do update set organizer_details=excluded.organizer_details,
    submitted_at=now(),organizer_status='approved',review_note=null,reviewed_at=null
    where (promoter_registrations.submitted_at is null or promoter_registrations.organizer_status in
      ('pending_review','additional_information_required')) and promoter_registrations.organizer_status not in ('rejected','suspended','revoked');
  if not found then
    if public.outsyd_organizer_approved(p_did,p_domain) then return; end if;
    raise exception 'This promoter account cannot be registered.';
  end if;
  insert into public.promoter_profiles(privy_did,slug,name,city,bio,is_public)
    values(p_did,p_slug,p_details->>'name',p_city,p_details->>'description',true)
    on conflict(privy_did) do update set name=excluded.name,city=excluded.city,bio=excluded.bio,is_public=true
    where not promoter_profiles.is_public;
end
$$;

create function public.outsyd_select_free_plan(p_did text,p_domain text)
returns void language plpgsql security invoker set search_path='' as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_did || p_domain,740));
  if public.outsyd_pro_plan(p_did,p_domain) is not null then raise exception 'A paid Outsyd Pro plan is already active.'; end if;
  update public.promoter_registrations set free_activated_at=coalesce(free_activated_at,now())
    where privy_did=p_did and domain=p_domain and organizer_status='approved' and submitted_at is not null
      and not exists(select from public.member_settings where privy_did=p_did and deactivated_at is not null);
  if not found then raise exception 'Register as a promoter before choosing Free.'; end if;
end
$$;
revoke execute on function public.outsyd_select_free_plan(text,text) from public,anon,authenticated;
grant execute on function public.outsyd_select_free_plan(text,text) to service_role;

create or replace function public.outsyd_save_promoter_event(p_did text,p_domain text,p_event uuid,p_details jsonb,p_tiers jsonb)
returns uuid language plpgsql security invoker set search_path='' as $$
declare
  entitlement text;
  item jsonb;
  event_row public.events;
  ticket public.ticket_types;
  start_time timestamptz;
  end_time timestamptz;
  publish boolean;
  group_limit int;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_did || p_domain,741));
  entitlement := public.outsyd_promoter_plan(p_did,p_domain);
  if entitlement is null then raise exception 'An active Pro plan is required.'; end if;
  
  start_time := (p_details->>'starts_at')::timestamptz;
  end_time := (p_details->>'ends_at')::timestamptz;
  publish := coalesce((p_details->>'published')::boolean,false);
  if entitlement='free' and exists (select from jsonb_array_elements(p_tiers) where (value->>'price_kobo')::int>200000 or value->>'eth_wei' is not null) then
    raise exception 'Free tickets must be in naira and cost at most NGN 2,000 per ticket.';
  end if;
  group_limit := coalesce((p_details->>'max_tickets_per_user')::integer,1);
  if start_time>=end_time or (publish and start_time<=now()) then raise exception 'Choose a valid upcoming event date.'; end if;
  if group_limit not between 1 and 10 or (entitlement<>'premium' and group_limit<>1) then
    raise exception 'Group ticket checkout requires Premium.';
  end if;
  if entitlement<>'premium' and coalesce((p_details->>'promoter_featured')::boolean,false) then
    raise exception 'Featured placement requires Premium.';
  end if;
  if p_event is not null then
    select * into event_row from public.events where id=p_event and promoter_did=p_did and is_test=(p_domain='test') for update;
    if not found then raise exception 'Event not found.'; end if;
    if entitlement='free' and event_row.published and not event_row.promoter_free_listing then raise exception 'Upgrade to edit a published event.'; end if;
    if event_row.starts_at<=now() then raise exception 'Past events are read-only.'; end if;
  end if;
  if publish and entitlement='basic' and (select count(*) from public.events where promoter_did=p_did
    and is_test=(p_domain='test') and published and starts_at>now() and id is distinct from p_event)>=5 then
    raise exception 'Basic allows up to five upcoming published events.';
  end if;
  if p_event is null then
    insert into public.events (slug,title,description,starts_at,ends_at,venue,city,category,image_url,published,is_test,
      promoter_did,max_tickets_per_user,promoter_featured,promoter_free_listing)
      values(p_details->>'slug',p_details->>'title',p_details->>'description',start_time,end_time,
        p_details->>'venue',p_details->>'city',p_details->>'category',p_details->>'image_url',publish,p_domain='test',
        p_did,group_limit,coalesce((p_details->>'promoter_featured')::boolean,false),entitlement='free') returning id into p_event;
  else
    update public.events set title=p_details->>'title',description=p_details->>'description',starts_at=start_time,ends_at=end_time,
      venue=p_details->>'venue',city=p_details->>'city',category=p_details->>'category',image_url=p_details->>'image_url',
      published=publish,max_tickets_per_user=group_limit,promoter_featured=coalesce((p_details->>'promoter_featured')::boolean,false),
      promoter_free_listing=case when entitlement='free' then true when publish then false else promoter_free_listing end,
      rating=case when entitlement='free' then null else rating end where id=p_event;
  end if;

  if (publish or entitlement<>'free') and not exists (select from jsonb_array_elements(p_tiers) where coalesce((value->>'active')::boolean,true)) then
    raise exception 'Add at least one active ticket tier.';
  end if;
  for item in select value from jsonb_array_elements(p_tiers) loop
    select * into ticket from public.ticket_types where event_id=p_event and name=item->>'name' for update;
    if found and (item->>'capacity')::int < (select coalesce(sum(quantity),0) from public.orders
      where ticket_type_id=ticket.id and (status='paid' or (status='pending' and expires_at>now()))) then
      raise exception 'Capacity cannot be lower than tickets already sold or reserved.';
    end if;
    insert into public.ticket_types(event_id,name,price_kobo,eth_wei,capacity,active)
      values(p_event,item->>'name',(item->>'price_kobo')::int,item->>'eth_wei',(item->>'capacity')::int,coalesce((item->>'active')::boolean,true))
      on conflict(event_id,name) do update set price_kobo=excluded.price_kobo,eth_wei=excluded.eth_wei,
        capacity=excluded.capacity,active=excluded.active;
  end loop;
  update public.ticket_types set active=false where event_id=p_event
    and not exists(select from jsonb_array_elements(p_tiers) where value->>'name'=ticket_types.name);
  return p_event;
end
$$;
create or replace function public.outsyd_public_promoter_events_v2(p_events uuid[])
returns table(event_id uuid,slug text,name text,badge text,premium boolean,featured boolean,restricted boolean)
language sql stable security invoker set search_path='' as $$
  select e.id, case when approved.ok and p.is_public then p.slug end,
    case when approved.ok and p.is_public then p.name end,
    case when p.is_public and not e.promoter_free_listing then public.outsyd_promoter_badge(e.promoter_did,environment.domain) end,
    coalesce(access.plan='premium',false),coalesce(approved.ok and access.plan='premium' and e.promoter_featured,false), public.outsyd_promoter_restricted(e.promoter_did,environment.domain)
  from public.events e join public.promoter_profiles p on p.privy_did=e.promoter_did
  cross join lateral (select case when e.is_test then 'test' else 'live' end as domain) environment
  cross join lateral (select public.outsyd_pro_plan(e.promoter_did,environment.domain) as plan) access
  cross join lateral (select public.outsyd_organizer_approved(e.promoter_did,environment.domain) as ok) approved
  where e.id=any(p_events) and e.published
$$;
create or replace function public.outsyd_pro_notices(p_did text,p_domain text)
returns table(id text,title text,detail text,date timestamptz)
language sql stable security invoker set search_path='' as $$
  select 'pro-payment:' || c.id::text,'Outsyd Pro is active',
    'Your paid benefits and Early Access checkmark are ready.',c.paid_at
  from public.pro_checkouts c where c.privy_did=p_did and c.domain=p_domain and c.paid_at is not null
    and exists(select from public.pro_payments p where p.checkout_id=c.id and p.reference='outsyd-pro-'||c.id::text and p.reversed_at is null)
  union all
  select 'pro-review:' || a.id::text,'Promoter account update',replace(a.status,'_',' '),a.created_at
  from public.promoter_review_actions a where a.privy_did=p_did and a.domain=p_domain
    and a.status in ('approved','additional_information_required','rejected','suspended','revoked')
  union all
  select 'pro-verification-available','Identity verification is available',
    'Complete NIN and facial verification to retain your Outsyd Pro checkmark.',d.notified_at
  from public.promoter_verification_deadlines d where d.privy_did=p_did and d.domain=p_domain
  union all
  select 'pro-verification-reminder:' || reminder.when_at::text,'Identity verification reminder',
    'Complete verification before your checkmark deadline.',reminder.when_at
  from public.promoter_verification_deadlines d cross join public.promoter_verification_rollout r
    cross join lateral (
      select d.notified_at+make_interval(days=>day) as when_at from unnest(r.reminder_days) days(day)
      union select d.deadline-interval '7 days'
      union select d.deadline-interval '1 day'
    ) reminder
  where d.privy_did=p_did and d.domain=p_domain and r.phase in ('grace','enforcement')
    and reminder.when_at between d.notified_at and least(now(),d.deadline)
    and public.outsyd_promoter_badge(p_did,p_domain) like 'early_access_%'
  union all
  select 'pro-badge-expired','Your Early Access checkmark expired',
    'Your paid benefits remain available. Complete identity verification to restore your checkmark.',d.deadline
  from public.promoter_verification_deadlines d cross join public.promoter_verification_rollout r
  where d.privy_did=p_did and d.domain=p_domain and r.phase in ('grace','enforcement') and d.deadline<=now()
    and public.outsyd_pro_plan(p_did,p_domain) is not null and public.outsyd_organizer_approved(p_did,p_domain)
    and public.outsyd_promoter_badge(p_did,p_domain) is null
  union all
  select 'pro-verification-paused:' || a.id::text,'Identity verification is temporarily unavailable',
    'Your checkmark deadline is paused while verification is unavailable.',a.created_at
  from public.promoter_review_actions a cross join public.promoter_verification_rollout r
    join public.promoter_verification_deadlines d on d.privy_did=p_did and d.domain=p_domain
  where a.status='paused' and a.domain=p_domain and r.phase='paused' and d.deadline>=r.paused_at
    and a.created_at=r.paused_at
  union all
  select 'pro-identity:' || c.id::text,
    case c.status when 'verified' then 'Identity verified' when 'technical_error' then 'Verification temporarily unavailable' else 'Identity verification update' end,
    case c.status when 'verified' then 'Your official checkmark is ready while your subscription stays active.'
      when 'technical_error' then 'Try again when verification is available.' else 'Review your information or contact support for assistance.' end,
    coalesce(c.completed_at,c.created_at)
  from public.promoter_identity_cases c where c.privy_did=p_did and c.domain=p_domain and c.mode='live'
    and c.status in ('verified','unsuccessful','technical_error','manual_review')
$$;
create or replace function public.outsyd_promoter_admin_counts(p_domain text)
returns jsonb language sql stable security invoker set search_path='' as $$
  with promoter as (
    select r.organizer_status,public.outsyd_promoter_plan(r.privy_did,p_domain) as plan,
      public.outsyd_promoter_badge(r.privy_did,p_domain) as badge,
      d.deadline,c.status
    from public.promoter_registrations r
    left join public.promoter_verification_deadlines d on d.privy_did=r.privy_did and d.domain=r.domain
    left join lateral(select status from public.promoter_identity_cases c where c.privy_did=r.privy_did and c.domain=r.domain
      order by c.created_at desc limit 1) c on true
    where r.domain=p_domain and r.submitted_at is not null
  )
  select jsonb_build_object('Promoters',count(*),'Free',count(*) filter(where plan='free'),
    'Active Basic',count(*) filter(where plan='basic'),'Active Premium',count(*) filter(where plan='premium'),
    'Early Access',count(*) filter(where badge like 'early_access_%'),'Identity verified',count(*) filter(where badge like 'verified_%'),
    'Pending reviews',count(*) filter(where organizer_status='pending_review'),
    'Pending verification',count(*) filter(where status in ('pending','manual_review')),
    'Failed verification',count(*) filter(where status in ('unsuccessful','technical_error')),
    'Upcoming deadlines',count(*) filter(where deadline>now()),'Revoked',count(*) filter(where organizer_status='revoked' or status='revoked'))
  from promoter
$$;
