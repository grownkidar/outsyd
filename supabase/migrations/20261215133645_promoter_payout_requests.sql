-- Test-only settlement fixtures. No application endpoint can release money into this table.
create table public.test_payout_clearances (
  order_id uuid primary key references public.ticket_finance_orders(order_id),
  settlement_reference text not null check (char_length(settlement_reference) between 1 and 120),
  disposition text not null check (disposition in ('retained','direct')),
  cleared_kobo integer not null check (cleared_kobo>=0),
  promoter_processing_fee_kobo integer not null check (promoter_processing_fee_kobo>=0)
);

create table public.test_payout_destinations (
  id uuid primary key default gen_random_uuid(),
  promoter_did text not null,
  beneficiary_name text not null check (char_length(beneficiary_name) between 2 and 120),
  bank_name text not null check (char_length(bank_name) between 1 and 120),
  last_four text not null check (last_four ~ '^[0-9]{4}$'),
  verified_at timestamptz not null default now(),
  replaced_at timestamptz,
  unique (id,promoter_did)
);

create unique index test_payout_destination_current on public.test_payout_destinations(promoter_did) where replaced_at is null;

create table public.test_payout_bank_checks (
  promoter_did text primary key,
  window_at timestamptz not null,
  attempts smallint not null check (attempts between 1 and 5)
);

create table public.test_payout_requests (
  id uuid primary key,
  promoter_did text not null,
  destination_id uuid not null,
  amount_kobo integer not null check (amount_kobo>=100000),
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by text,
  review_note text check (char_length(review_note)<=500),
  check (status='pending' and reviewed_at is null and reviewed_by is null and review_note is null
    or status in ('approved','rejected') and reviewed_at is not null and reviewed_by is not null),
  check (status<>'rejected' or (review_note is not null and char_length(trim(review_note))>=5)),
  foreign key (destination_id,promoter_did) references public.test_payout_destinations(id,promoter_did)
);

create index test_payout_requests_owner on public.test_payout_requests(promoter_did,created_at desc,id);
create index test_payout_requests_queue on public.test_payout_requests(status,created_at,id);

alter table public.test_payout_clearances enable row level security;
alter table public.test_payout_destinations enable row level security;
alter table public.test_payout_bank_checks enable row level security;
alter table public.test_payout_requests enable row level security;
revoke all on public.test_payout_clearances,public.test_payout_destinations,public.test_payout_bank_checks,public.test_payout_requests
  from public,anon,authenticated,service_role;
grant select on public.test_payout_clearances to service_role;
grant select,insert on public.test_payout_destinations,public.test_payout_bank_checks,public.test_payout_requests to service_role;
grant update (replaced_at) on public.test_payout_destinations to service_role;
grant update (window_at,attempts) on public.test_payout_bank_checks to service_role;
grant update (status,reviewed_at,reviewed_by,review_note) on public.test_payout_requests to service_role;

create function public.outsyd_test_payout_eligible(p_did text)
returns boolean language sql stable security invoker set search_path='' as $$
  select public.outsyd_organizer_approved(p_did,'test') and not exists (
    select from public.member_settings where privy_did=p_did and deactivated_at is not null
  )
$$;

create function public.outsyd_payout_name_key(p_name text)
returns text language sql immutable strict security invoker set search_path='' as $$
  select string_agg(word,' ' order by word collate "C")
  from regexp_split_to_table(lower(normalize(p_name)), '[[:space:]]+') as names(word)
  where word<>''
$$;

create function public.outsyd_test_payout_balance(p_did text)
returns table(cleared_kobo bigint,reserved_kobo bigint,available_kobo bigint)
language sql stable security invoker set search_path='' as $$
  with funds as (
    select coalesce(sum(least(clearance.cleared_kobo,greatest(0,position.gross_sales_kobo-position.refunded_kobo
      -position.commission_kobo-clearance.promoter_processing_fee_kobo))),0)::bigint as cleared
    from public.ticket_finance_positions position join public.test_payout_clearances clearance using (order_id)
    where position.promoter_did=p_did and position.domain='test' and position.financial_status='awaiting_settlement'
      and clearance.disposition='retained' and clearance.promoter_processing_fee_kobo<=position.processing_fee_kobo
  ), reservations as (
    select coalesce(sum(amount_kobo),0) as reserved from public.test_payout_requests
    where promoter_did=p_did and status in ('pending','approved')
  )
  select cleared,reserved,greatest(0,cleared-reserved) from funds cross join reservations
$$;

create function public.outsyd_allow_test_bank_check(p_did text)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
  if not public.outsyd_test_payout_eligible(p_did) then raise exception 'This promoter is ineligible for test payouts.'; end if;
  insert into public.test_payout_bank_checks as checks(promoter_did,window_at,attempts) values (p_did,now(),1)
  on conflict (promoter_did) do update set
    attempts=case when checks.window_at<=now()-interval '15 minutes' then 1 else checks.attempts+1 end,
    window_at=case when checks.window_at<=now()-interval '15 minutes' then now() else checks.window_at end
  where checks.attempts<5 or checks.window_at<=now()-interval '15 minutes';
  return found;
end
$$;

create function public.outsyd_save_test_payout_destination(p_did text,p_beneficiary text,p_bank text,p_last_four text)
returns uuid language plpgsql security invoker set search_path='' as $$
declare
  profile_name text;
  id uuid;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('test-payouts:'||p_did,514));
  if not public.outsyd_test_payout_eligible(p_did) then raise exception 'This promoter is ineligible for test payouts.'; end if;
  select details->>'fullName' into profile_name from public.profiles where privy_did=p_did for share;
  if public.outsyd_payout_name_key(profile_name) is null
    or public.outsyd_payout_name_key(profile_name) is distinct from public.outsyd_payout_name_key(p_beneficiary) then
    raise exception 'The bank account name must match the full name in your Outsyd profile.';
  end if;
  update public.test_payout_destinations set replaced_at=now() where promoter_did=p_did and replaced_at is null;
  insert into public.test_payout_destinations (promoter_did,beneficiary_name,bank_name,last_four)
  values (p_did,p_beneficiary,p_bank,p_last_four) returning test_payout_destinations.id into id;
  return id;
end
$$;

create function public.outsyd_request_test_payout(p_did text,p_id uuid,p_destination uuid,p_amount integer)
returns text language plpgsql security invoker set search_path='' as $$
declare
  earlier public.test_payout_requests;
  profile_name text;
  beneficiary text;
  available bigint;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('test-payouts:'||p_did,514));
  if not public.outsyd_test_payout_eligible(p_did) then raise exception 'This promoter is ineligible for test payouts.'; end if;
  select * into earlier from public.test_payout_requests where id=p_id;
  if found then
    if earlier.promoter_did is distinct from p_did or earlier.destination_id is distinct from p_destination
      or earlier.amount_kobo is distinct from p_amount then raise exception 'Payment request reference is already in use.'; end if;
    return earlier.status;
  end if;
  if p_amount is null or p_amount<100000 then raise exception 'The minimum test payout is ₦1,000.'; end if;
  select details->>'fullName' into profile_name from public.profiles where privy_did=p_did for share;
  select beneficiary_name into beneficiary from public.test_payout_destinations
  where id=p_destination and promoter_did=p_did and replaced_at is null;
  if beneficiary is null or public.outsyd_payout_name_key(profile_name) is distinct from public.outsyd_payout_name_key(beneficiary) then
    raise exception 'Verify a bank account in the name on your Outsyd profile.';
  end if;
  select available_kobo into available from public.outsyd_test_payout_balance(p_did);
  if p_amount>available then raise exception 'Your available test balance has changed. Choose a smaller amount.'; end if;
  insert into public.test_payout_requests (id,promoter_did,destination_id,amount_kobo) values (p_id,p_did,p_destination,p_amount);
  return 'pending';
end
$$;

create function public.outsyd_review_test_payout(p_actor text,p_id uuid,p_decision text,p_note text)
returns text language plpgsql security invoker set search_path='' as $$
declare
  request_row public.test_payout_requests;
  profile_name text;
  beneficiary text;
  sufficient boolean;
begin
  if p_actor is null or p_decision is null or p_decision not in ('approved','rejected') then
    raise exception 'Choose a valid test payout decision.';
  end if;
  select * into request_row from public.test_payout_requests where id=p_id;
  if not found then raise exception 'Test payment request not found.'; end if;
  if request_row.promoter_did=p_actor then raise exception 'A finance reviewer cannot decide their own payment request.'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('test-payouts:'||request_row.promoter_did,514));
  select * into strict request_row from public.test_payout_requests where id=p_id for update;
  if request_row.status=p_decision then return request_row.status; end if;
  if request_row.status<>'pending' then raise exception 'This payment request has already been reviewed.'; end if;

  if p_decision='approved' then
    if not public.outsyd_test_payout_eligible(request_row.promoter_did) then raise exception 'The promoter is ineligible for test payouts.'; end if;
    select details->>'fullName' into profile_name from public.profiles where privy_did=request_row.promoter_did for share;
    select beneficiary_name into beneficiary from public.test_payout_destinations
    where id=request_row.destination_id and promoter_did=request_row.promoter_did and replaced_at is null;
    if beneficiary is null or public.outsyd_payout_name_key(profile_name) is distinct from public.outsyd_payout_name_key(beneficiary) then
      raise exception 'The verified bank destination changed. Reject this request before the promoter submits another.';
    end if;
    select cleared_kobo>=reserved_kobo into sufficient from public.outsyd_test_payout_balance(request_row.promoter_did);
    if not sufficient then raise exception 'Cleared funds no longer cover the reserved requests.'; end if;
  elsif p_note is null or char_length(trim(p_note))<5 then
    raise exception 'Enter a reason for rejecting this request.';
  end if;

  update public.test_payout_requests set status=p_decision,reviewed_at=now(),reviewed_by=p_actor,review_note=nullif(trim(p_note),'')
  where id=p_id;
  return p_decision;
end
$$;

create function public.outsyd_test_payout_workspace(p_did text)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare
  result jsonb;
begin
  if not public.outsyd_test_payout_eligible(p_did) then return null; end if;
  select jsonb_build_object(
    'availableKobo',balance.available_kobo::text,'reservedKobo',balance.reserved_kobo::text,'minimumKobo',100000,'feeKobo',0,
    'destination',(select jsonb_build_object('id',destination.id,'beneficiary',destination.beneficiary_name,
      'bank',destination.bank_name,'lastFour',destination.last_four)
      from public.test_payout_destinations destination join public.profiles profile on profile.privy_did=destination.promoter_did
      where destination.promoter_did=p_did and destination.replaced_at is null
      and public.outsyd_payout_name_key(profile.details->>'fullName')=public.outsyd_payout_name_key(destination.beneficiary_name)),
    'requests',coalesce((select jsonb_agg(jsonb_build_object('id',request.id,'status',request.status,
      'amountKobo',request.amount_kobo,'createdAt',request.created_at,'updatedAt',request.reviewed_at,
      'bank',destination.bank_name,'lastFour',destination.last_four) order by request.created_at desc,request.id)
      from (select * from public.test_payout_requests where promoter_did=p_did order by created_at desc,id limit 25) request
      join public.test_payout_destinations destination on destination.id=request.destination_id),'[]'::jsonb)
  ) into result from public.outsyd_test_payout_balance(p_did) balance;
  return result;
end
$$;

revoke execute on function public.outsyd_test_payout_eligible(text),public.outsyd_payout_name_key(text),
  public.outsyd_test_payout_balance(text),public.outsyd_allow_test_bank_check(text),
  public.outsyd_save_test_payout_destination(text,text,text,text),public.outsyd_request_test_payout(text,uuid,uuid,integer),
  public.outsyd_review_test_payout(text,uuid,text,text),public.outsyd_test_payout_workspace(text) from public,anon,authenticated;
grant execute on function public.outsyd_test_payout_eligible(text),public.outsyd_payout_name_key(text),
  public.outsyd_test_payout_balance(text),public.outsyd_allow_test_bank_check(text),
  public.outsyd_save_test_payout_destination(text,text,text,text),public.outsyd_request_test_payout(text,uuid,uuid,integer),
  public.outsyd_review_test_payout(text,uuid,text,text),public.outsyd_test_payout_workspace(text) to service_role;
