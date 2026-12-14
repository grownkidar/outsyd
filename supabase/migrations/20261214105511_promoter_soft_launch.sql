alter table public.promoter_registrations
  add column organizer_status text not null default 'pending_review'
    check (organizer_status in ('pending_review','approved','additional_information_required','rejected','suspended','revoked')),
  add column organizer_details jsonb,
  add column submitted_at timestamptz,
  add column review_note text,
  add column reviewed_at timestamptz;
-- Legacy hosted links and outcomes do not constitute organizer review or Prembly verification.
update public.promoter_registrations set verification_url=null;

create table public.promoter_review_actions (
  id uuid primary key default gen_random_uuid(),
  privy_did text not null,
  domain text not null,
  actor_did text not null,
  previous_status text not null,
  status text not null,
  note text,
  created_at timestamptz not null default now()
);
alter table public.promoter_review_actions enable row level security;
revoke all on public.promoter_review_actions from public,anon,authenticated;
grant select,insert on public.promoter_review_actions to service_role;

alter table public.pro_checkouts add column disclosure_version text, add column disclosure_accepted_at timestamptz;
alter table public.pro_payments add column reversed_at timestamptz;

create function public.outsyd_submit_organizer(p_did text,p_domain text,p_slug text,p_city text,p_details jsonb)
returns void language plpgsql security invoker set search_path='' as $$
begin
  insert into public.promoter_registrations(privy_did,domain,attempt_id,organizer_details,submitted_at)
    values(p_did,p_domain,gen_random_uuid(),p_details,now())
  on conflict(privy_did,domain) do update set organizer_details=excluded.organizer_details,
    submitted_at=now(),organizer_status='pending_review',review_note=null,reviewed_at=null
  where promoter_registrations.submitted_at is null
    or promoter_registrations.organizer_status='additional_information_required';
  if not found then raise exception 'Your current application cannot be resubmitted.'; end if;
  insert into public.promoter_profiles(privy_did,slug,name,city,bio,is_public)
    values(p_did,p_slug,p_details->>'name',p_city,p_details->>'description',false)
  on conflict(privy_did) do nothing;
end
$$;

create function public.outsyd_review_organizer(p_actor text,p_did text,p_domain text,p_status text,p_note text)
returns void language plpgsql security invoker set search_path='' as $$
declare registration public.promoter_registrations;
begin
  if p_actor=p_did then raise exception 'Another reviewer must review your application.'; end if;
  select * into registration from public.promoter_registrations where privy_did=p_did and domain=p_domain for update;
  if not found or registration.submitted_at is null then raise exception 'Application was not found.'; end if;
  if not (
    (registration.organizer_status='pending_review' and p_status in ('approved','additional_information_required','rejected','suspended'))
    or (registration.organizer_status='approved' and p_status in ('suspended','revoked'))
    or (registration.organizer_status='suspended' and p_status in ('approved','revoked'))
  ) then raise exception 'This review decision is unavailable.'; end if;
  update public.promoter_registrations set organizer_status=p_status,review_note=p_note,reviewed_at=now(),
    free_activated_at=case when p_status='approved' then coalesce(free_activated_at,now()) else free_activated_at end
    where privy_did=p_did and domain=p_domain;
  if p_status='approved' then
    update public.promoter_profiles set is_public=true,name=registration.organizer_details->>'name',
      bio=registration.organizer_details->>'description' where privy_did=p_did and not is_public;
  end if;
  insert into public.promoter_review_actions(privy_did,domain,actor_did,previous_status,status,note)
    values(p_did,p_domain,p_actor,registration.organizer_status,p_status,p_note);
end
$$;

-- Organizer approval and identity verification have separate sources of truth.
alter table public.promoter_registrations drop constraint promoter_registrations_check;

create or replace function public.outsyd_promoter_plan(p_did text,p_domain text)
returns text language sql stable security invoker set search_path='' as $$
  select coalesce(public.outsyd_pro_plan(p_did,p_domain),
    case when r.organizer_status='approved' and r.free_activated_at is not null then 'free' end)
  from public.promoter_registrations r
  where r.privy_did=p_did and r.domain=p_domain and r.submitted_at is not null
    and r.organizer_status not in ('rejected','suspended','revoked')
    and not exists (select from public.member_settings where privy_did=p_did and deactivated_at is not null)
$$;

create function public.outsyd_organizer_approved(p_did text,p_domain text)
returns boolean language sql stable security invoker set search_path='' as $$
  select exists(select from public.promoter_registrations where privy_did=p_did and domain=p_domain
    and organizer_status='approved' and submitted_at is not null)
$$;

create table public.promoter_identity_cases (
  id uuid primary key default gen_random_uuid(),
  privy_did text not null,
  domain text not null check (domain in ('test','live')),
  provider text not null,
  mode text not null check (mode in ('simulation','sandbox','live')),
  status text not null check (status in ('pending','verified','unsuccessful','technical_error','manual_review','revoked')),
  reference text,
  nin_verified boolean not null default false,
  profile_matched boolean not null default false,
  face_matched boolean not null default false,
  liveness_verified boolean not null default false,
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  revoked_at timestamptz,
  check (status<>'verified' or (nin_verified and profile_matched and face_matched and liveness_verified and completed_at is not null)),
  unique(provider,mode,reference)
);
create index promoter_identity_cases_owner on public.promoter_identity_cases(privy_did,domain,created_at desc);
create table public.promoter_verification_rollout (
  id boolean primary key default true check (id),
  phase text not null default 'early_access' check (phase in ('early_access','grace','enforcement','paused')),
  grace_days integer not null default 30 check (grace_days between 1 and 180),
  retry_limit integer not null default 3 check (retry_limit between 1 and 15),
  reminder_days int[] not null default '{7,14}',
  paused_at timestamptz
);
insert into public.promoter_verification_rollout default values;
create table public.promoter_verification_deadlines (
  privy_did text not null,
  domain text not null check (domain in ('test','live')),
  notified_at timestamptz not null,
  deadline timestamptz not null,
  primary key(privy_did,domain)
);
alter table public.promoter_identity_cases enable row level security;
alter table public.promoter_verification_rollout enable row level security;
alter table public.promoter_verification_deadlines enable row level security;
revoke all on public.promoter_identity_cases,public.promoter_verification_rollout,public.promoter_verification_deadlines from public,anon,authenticated;
grant select,insert,update on public.promoter_identity_cases,public.promoter_verification_rollout,public.promoter_verification_deadlines to service_role;

create function public.outsyd_promoter_badge(p_did text,p_domain text)
returns text language sql stable security invoker set search_path='' as $$
  select case
    when p_domain='live' and exists(select from public.promoter_identity_cases c where c.privy_did=p_did and c.domain='live'
      and c.provider='prembly' and c.mode='live' and c.status='verified' and c.revoked_at is null)
      then 'verified_' || access.plan
    when p_domain='live' and exists(select from public.promoter_identity_cases c where c.privy_did=p_did and c.domain='live'
      and c.provider='prembly' and c.mode='live' and c.status='revoked') then null
    when r.phase='early_access' or d.deadline>=coalesce(r.paused_at,now()) then 'early_access_' || access.plan
  end
  from public.promoter_verification_rollout r cross join lateral (select public.outsyd_pro_plan(p_did,p_domain) as plan) access
    left join public.promoter_verification_deadlines d on d.privy_did=p_did and d.domain=p_domain
  where access.plan in ('basic','premium') and public.outsyd_organizer_approved(p_did,p_domain)
$$;


create function public.outsyd_promoter_restricted(p_did text,p_domain text)
returns boolean language sql stable security invoker set search_path='' as $$
  select exists(select from public.promoter_registrations where privy_did=p_did and domain=p_domain and submitted_at is not null
    and organizer_status in ('suspended','revoked','rejected'))
$$;
revoke execute on function public.outsyd_promoter_restricted(text,text) from public,anon,authenticated;
grant execute on function public.outsyd_promoter_restricted(text,text) to service_role;

create function public.outsyd_public_promoter_events_v2(p_events uuid[])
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

revoke execute on function public.outsyd_submit_organizer(text,text,text,text,jsonb),public.outsyd_review_organizer(text,text,text,text,text),
  public.outsyd_organizer_approved(text,text),public.outsyd_promoter_badge(text,text),public.outsyd_public_promoter_events_v2(uuid[]) from public,anon,authenticated;
grant execute on function public.outsyd_submit_organizer(text,text,text,text,jsonb),public.outsyd_review_organizer(text,text,text,text,text),
  public.outsyd_organizer_approved(text,text),public.outsyd_promoter_badge(text,text),public.outsyd_public_promoter_events_v2(uuid[]) to service_role;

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
  if publish and not public.outsyd_organizer_approved(p_did,p_domain) then raise exception 'Organizer approval is required to publish.'; end if;
  if entitlement='free' and (publish or jsonb_array_length(p_tiers)<>0) then
    raise exception 'Free supports event drafts only. Upgrade to publish or add tickets.';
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
    if entitlement='free' and event_row.published then raise exception 'Upgrade to edit a published event.'; end if;
    if event_row.starts_at<=now() then raise exception 'Past events are read-only.'; end if;
  end if;
  if publish and entitlement='basic' and (select count(*) from public.events where promoter_did=p_did
    and is_test=(p_domain='test') and published and starts_at>now() and id is distinct from p_event)>=5 then
    raise exception 'Basic allows up to five upcoming published events.';
  end if;
  if p_event is null then
    if entitlement='free' then
      -- Drafts use the same ownership foreign key as published events.
      insert into public.promoter_profiles(privy_did,slug,name,city,is_public)
        values(p_did,left(replace(gen_random_uuid()::text,'-',''),24),'Promoter','',false)
        on conflict(privy_did) do nothing;
    end if;
    insert into public.events (slug,title,description,starts_at,ends_at,venue,city,category,image_url,published,is_test,
      promoter_did,max_tickets_per_user,promoter_featured)
      values(p_details->>'slug',p_details->>'title',p_details->>'description',start_time,end_time,
        p_details->>'venue',p_details->>'city',p_details->>'category',p_details->>'image_url',publish,p_domain='test',
        p_did,group_limit,coalesce((p_details->>'promoter_featured')::boolean,false)) returning id into p_event;
  else
    update public.events set title=p_details->>'title',description=p_details->>'description',starts_at=start_time,ends_at=end_time,
      venue=p_details->>'venue',city=p_details->>'city',category=p_details->>'category',image_url=p_details->>'image_url',
      published=publish,max_tickets_per_user=group_limit,promoter_featured=coalesce((p_details->>'promoter_featured')::boolean,false)
      where id=p_event;
  end if;

  if entitlement='free' then return p_event; end if;
  if not exists (select from jsonb_array_elements(p_tiers) where coalesce((value->>'active')::boolean,true)) then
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


create function public.outsyd_reverse_pro_charge(p_reference text,p_domain text)
returns void language plpgsql security invoker set search_path='' as $$
declare payment public.pro_payments; checkout public.pro_checkouts;
begin
  select p.* into payment from public.pro_payments p join public.pro_checkouts c on c.id=p.checkout_id
    where p.reference=p_reference and c.domain=p_domain;
  if not found then return; end if;
  select * into checkout from public.pro_checkouts where id=payment.checkout_id for update;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(checkout.privy_did || checkout.domain,740));
  update public.pro_payments set reversed_at=now() where reference=p_reference and reversed_at is null;
  if not found then return; end if;
  update public.pro_memberships m set paid_until=coalesce(
    (select max(p.paid_until) from public.pro_payments p where p.checkout_id=m.checkout_id and p.reversed_at is null),now())
    where m.checkout_id=checkout.id;
end
$$;

create function public.outsyd_review_queue(p_domain text,p_query text,p_status text,p_plan text,p_offset integer,p_identity text,p_badge text,p_deadline text)
returns table(privy_did text,organizer_status text,organizer_details jsonb,submitted_at timestamptz,review_note text,plan text,
  badge text,deadline timestamptz,identity_status text)
language sql stable security invoker set search_path='' as $$
  select r.privy_did,r.organizer_status,r.organizer_details,r.submitted_at,r.review_note,access.plan,
    public.outsyd_promoter_badge(r.privy_did,p_domain),d.deadline,c.status
  from public.promoter_registrations r
  cross join lateral (select public.outsyd_promoter_plan(r.privy_did,p_domain) as plan) access
  left join public.profiles p on p.privy_did=r.privy_did
  left join public.promoter_verification_deadlines d on d.privy_did=r.privy_did and d.domain=r.domain
  left join lateral(select status from public.promoter_identity_cases c where c.privy_did=r.privy_did and c.domain=r.domain
    order by c.created_at desc limit 1) c on true
  where r.domain=p_domain and r.submitted_at is not null and (p_status is null or r.organizer_status=p_status)
    and (p_plan is null or access.plan=p_plan)
    and (p_identity is null or c.status=p_identity)
    and (p_badge is null or coalesce(public.outsyd_promoter_badge(r.privy_did,p_domain),'none')=p_badge)
    and (p_deadline is null or (p_deadline='upcoming' and d.deadline>now()) or (p_deadline='expired' and d.deadline<=now()))
    and (p_query='' or strpos(lower(r.privy_did),lower(p_query))>0
      or strpos(lower(r.organizer_details->>'name'),lower(p_query))>0
      or strpos(lower(p.details->>'fullName'),lower(p_query))>0)
  order by r.submitted_at desc,r.privy_did limit 25 offset p_offset
$$;

create function public.outsyd_verification_settings(p_actor text,p_grace int,p_retry int,p_reminders int[])
returns void language plpgsql security invoker set search_path='' as $$
begin
  update public.promoter_verification_rollout set grace_days=p_grace,retry_limit=p_retry,reminder_days=p_reminders;
  insert into public.promoter_review_actions(privy_did,domain,actor_did,previous_status,status,note)
    values(p_actor,'live',p_actor,'settings','settings_updated',jsonb_build_object('graceDays',p_grace,'retryLimit',p_retry,'reminderDays',p_reminders)::text);
end
$$;

revoke execute on function public.outsyd_reverse_pro_charge(text,text),public.outsyd_review_queue(text,text,text,text,integer,text,text,text),
  public.outsyd_verification_settings(text,integer,integer,integer[]) from public,anon,authenticated;
grant execute on function public.outsyd_reverse_pro_charge(text,text),public.outsyd_review_queue(text,text,text,text,integer,text,text,text),
  public.outsyd_verification_settings(text,integer,integer,integer[]) to service_role;

create function public.outsyd_promoter_admin_counts(p_domain text)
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
  select jsonb_build_object('Organizers',count(*),'Free',count(*) filter(where plan='free'),
    'Active Basic',count(*) filter(where plan='basic'),'Active Premium',count(*) filter(where plan='premium'),
    'Early Access',count(*) filter(where badge like 'early_access_%'),'Identity verified',count(*) filter(where badge like 'verified_%'),
    'Pending reviews',count(*) filter(where organizer_status='pending_review'),
    'Pending verification',count(*) filter(where status in ('pending','manual_review')),
    'Failed verification',count(*) filter(where status in ('unsuccessful','technical_error')),
    'Upcoming deadlines',count(*) filter(where deadline>now()),'Revoked',count(*) filter(where organizer_status='revoked' or status='revoked'))
  from promoter
$$;
revoke execute on function public.outsyd_promoter_admin_counts(text) from public,anon,authenticated;
grant execute on function public.outsyd_promoter_admin_counts(text) to service_role;

create function public.outsyd_apply_identity_simulation(p_did text,p_reference text,p_result jsonb)
returns text language plpgsql security invoker set search_path='' as $$
declare case_row public.promoter_identity_cases; next_status text := p_result->>'status';
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_did,745));
  if not public.outsyd_organizer_approved(p_did,'test') or
    coalesce(public.outsyd_pro_plan(p_did,'test'),'') not in ('basic','premium') then
    raise exception 'An approved test organizer and a paid test plan are required.';
  end if;
  select * into case_row from public.promoter_identity_cases where provider='synthetic' and mode='simulation' and reference=p_reference;
  if found and case_row.privy_did<>p_did then raise exception 'Verification could not be found.'; end if;
  if found and case_row.status not in ('pending','manual_review') then return case_row.status; end if;
  if not found and (select count(*) from public.promoter_identity_cases where privy_did=p_did and domain='test'
      and mode='simulation' and status<>'technical_error' and created_at>=now()-interval '24 hours')
    >= (select retry_limit from public.promoter_verification_rollout) then
    raise exception 'The test verification attempt limit was reached.';
  end if;
  insert into public.promoter_identity_cases(privy_did,domain,provider,mode,status,reference,nin_verified,profile_matched,
    face_matched,liveness_verified,completed_at)
    values(p_did,'test','synthetic','simulation',next_status,p_reference,(p_result->>'nin_verified')::boolean,
      (p_result->>'profile_matched')::boolean,(p_result->>'face_matched')::boolean,(p_result->>'liveness_verified')::boolean,
      case when next_status not in ('pending','manual_review') then now() end)
  on conflict(provider,mode,reference) do update set status=excluded.status,nin_verified=excluded.nin_verified,
    profile_matched=excluded.profile_matched,face_matched=excluded.face_matched,liveness_verified=excluded.liveness_verified,
    completed_at=excluded.completed_at
    where promoter_identity_cases.privy_did=excluded.privy_did;
  if not found then raise exception 'Verification could not be found.'; end if;
  return next_status;
end
$$;

revoke execute on function public.outsyd_apply_identity_simulation(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.outsyd_apply_identity_simulation(text,text,jsonb) to service_role;

alter table public.promoter_verification_rollout add column paused_from text check (paused_from in ('grace','enforcement'));

create function public.outsyd_control_verification_rollout(p_actor text,p_action text,p_live_ready boolean)
returns void language plpgsql security invoker set search_path='' as $$
declare settings public.promoter_verification_rollout; current_phase text; resumed_at timestamptz := now();
begin
  select * into settings from public.promoter_verification_rollout where id for update;
  if p_action='launch' and settings.phase='early_access' and p_live_ready then
    insert into public.promoter_verification_deadlines(privy_did,domain,notified_at,deadline)
      select r.privy_did,'live',now(),now()+make_interval(days=>settings.grace_days)
      from public.promoter_registrations r where r.domain='live' and public.outsyd_promoter_badge(r.privy_did,'live') like 'early_access_%'
      on conflict(privy_did,domain) do nothing;
    current_phase := 'grace';
  elsif p_action='enforce' and settings.phase='grace' and p_live_ready then
    current_phase := 'enforcement';
  elsif p_action='pause' and settings.phase in ('grace','enforcement') then
    current_phase := 'paused';
  elsif p_action='resume' and settings.phase='paused' and p_live_ready then
    current_phase := settings.paused_from;
    update public.promoter_verification_deadlines set deadline=deadline+(resumed_at-settings.paused_at)
      where deadline>=settings.paused_at and domain='live';
  else
    raise exception 'This rollout action is unavailable. Live verification must be ready before launch or resumption.';
  end if;
  update public.promoter_verification_rollout set phase=current_phase,
    paused_at=case when current_phase='paused' then resumed_at end,
    paused_from=case when current_phase='paused' then settings.phase end where id;
  insert into public.promoter_review_actions(privy_did,domain,actor_did,previous_status,status)
    values(p_actor,'live',p_actor,settings.phase,current_phase);
end
$$;

create function public.outsyd_extend_verification_deadline(p_actor text,p_did text,p_days integer,p_note text)
returns void language plpgsql security invoker set search_path='' as $$
begin
  if p_actor=p_did or p_days not between 1 and 90 or length(trim(p_note))<5 then raise exception 'A separate reviewer and extension reason are required.'; end if;
  update public.promoter_verification_deadlines set deadline=greatest(now(),deadline)+make_interval(days=>p_days)
    where privy_did=p_did and domain='live';
  if not found then raise exception 'No verification deadline was found.'; end if;
  insert into public.promoter_review_actions(privy_did,domain,actor_did,previous_status,status,note)
    values(p_did,'live',p_actor,'deadline','extended',p_days::text || ' days. ' || p_note);
end
$$;

create function public.outsyd_revoke_identity(p_actor text,p_did text,p_note text)
returns void language plpgsql security invoker set search_path='' as $$
begin
  if p_actor=p_did or length(trim(p_note))<5 then raise exception 'A separate reviewer and revocation reason are required.'; end if;
  update public.promoter_identity_cases set status='revoked',revoked_at=now() where privy_did=p_did
    and domain='live' and mode='live' and provider='prembly' and status='verified';
  if not found then raise exception 'An active live verification was not found.'; end if;
  insert into public.promoter_review_actions(privy_did,domain,actor_did,previous_status,status,note)
    values(p_did,'live',p_actor,'verified','identity_revoked',p_note);
end
$$;

revoke execute on function public.outsyd_control_verification_rollout(text,text,boolean),
  public.outsyd_extend_verification_deadline(text,text,integer,text),public.outsyd_revoke_identity(text,text,text) from public,anon,authenticated;
grant execute on function public.outsyd_control_verification_rollout(text,text,boolean),
  public.outsyd_extend_verification_deadline(text,text,integer,text),public.outsyd_revoke_identity(text,text,text) to service_role;

create function public.outsyd_pro_notices(p_did text,p_domain text)
returns table(id text,title text,detail text,date timestamptz)
language sql stable security invoker set search_path='' as $$
  select 'pro-payment:' || c.id::text,'Outsyd Pro is active',
    'Your paid benefits are ready. Organizer approval unlocks public publishing and the Early Access checkmark.',c.paid_at
  from public.pro_checkouts c where c.privy_did=p_did and c.domain=p_domain and c.paid_at is not null
    and exists(select from public.pro_payments p where p.checkout_id=c.id and p.reference='outsyd-pro-'||c.id::text and p.reversed_at is null)
  union all
  select 'pro-review:' || a.id::text,'Organizer application update',replace(a.status,'_',' '),a.created_at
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
revoke execute on function public.outsyd_pro_notices(text,text) from public,anon,authenticated;
grant execute on function public.outsyd_pro_notices(text,text) to service_role;

create or replace function public.outsyd_reserve_pro_checkout(p_id uuid,p_did text,p_plan text,p_cycle text,p_provider text,p_domain text,p_email text,p_amount integer)
returns public.pro_checkouts language plpgsql security invoker set search_path='' as $$
declare checkout public.pro_checkouts;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_did || p_domain,740));
  if exists (select from public.pro_memberships where privy_did=p_did and domain=p_domain
    and (paid_until>now() or provider_status in ('active','attention'))) then
    raise exception 'Manage your current Pro subscription before starting another.';
  end if;
  select * into checkout from public.pro_checkouts where privy_did=p_did and domain=p_domain and paid_at is null;
  if found then
    if checkout.plan<>p_plan or checkout.cycle<>p_cycle then
      raise exception 'Resume your existing plan checkout to avoid a second charge.';
    end if;
    return checkout;
  end if;
  insert into public.pro_checkouts (id,privy_did,plan,cycle,provider_plan,domain,email,amount)
    values(p_id,p_did,p_plan,p_cycle,p_provider,p_domain,p_email,p_amount) returning * into checkout;
  return checkout;
end
$$;
create or replace function public.outsyd_reserve_event_checkout(
  p_id uuid,p_tier uuid,p_did text,p_wallet text,p_method text,p_chain int,p_treasury text,p_quantity int,p_promo text
) returns public.orders language plpgsql security invoker set search_path='' as $$
declare
  order_row public.orders;
  event_row public.events;
  offer public.promoter_discounts;
  adjusted bigint;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_id::text,238));
  select * into order_row from public.orders where id=p_id;
  if found then
    if order_row.promo_code is distinct from p_promo then raise exception 'Checkout reference is already in use.'; end if;
    return public.reserve_outsyd_order(p_id,p_tier,p_did,p_wallet,p_method,p_chain,p_treasury,p_quantity);
  end if;
  select e.* into event_row from public.events e join public.ticket_types t on t.event_id=e.id where t.id=p_tier for update of e;
  if public.outsyd_promoter_restricted(event_row.promoter_did,case when event_row.is_test then 'test' else 'live' end) then
    raise exception 'Ticket sales are unavailable for this event.';
  end if;
  if event_row.promoter_did is not null and (p_quantity>1 or p_promo is not null)
    and public.outsyd_pro_plan(event_row.promoter_did,case when event_row.is_test then 'test' else 'live' end) is distinct from 'premium' then
    raise exception 'This event does not currently offer that checkout option.';
  end if;
  order_row := public.reserve_outsyd_order(p_id,p_tier,p_did,p_wallet,p_method,p_chain,p_treasury,p_quantity);
  if p_promo is null then return order_row; end if;
  if p_method='eth' then raise exception 'Promotional codes apply to NGN payments.'; end if;
  select * into offer from public.promoter_discounts where event_id=event_row.id and code=p_promo for update;
  if not found or not offer.active or offer.expires_at<=now() or (select count(*) from public.orders o
    join public.ticket_types t on t.id=o.ticket_type_id where t.event_id=event_row.id and o.promo_code=p_promo
      and (o.status='paid' or (o.status='pending' and o.expires_at>now())))>=offer.max_uses then
    raise exception 'This promotional code is unavailable.';
  end if;
  adjusted := order_row.price_kobo::bigint*(100-offer.percent)/100;
  if adjusted<(case when p_method='card' then 5000 else 10000 end) then raise exception 'The discounted total is below the payment minimum.'; end if;
  update public.orders set promo_code=p_promo,price_kobo=adjusted where id=p_id returning * into order_row;
  return order_row;
end
$$;


