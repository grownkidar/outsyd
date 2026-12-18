create table public.live_ticket_settlements (
  order_id uuid primary key references public.ticket_finance_orders(order_id),
  provider_batch text not null check (provider_batch ~ '^[0-9]{1,30}$'),
  settled_at timestamptz not null,
  adjustment_pending boolean not null default false
);

-- An operator records a name after checking an independent legal identity source.
create table public.live_payout_identities (
  promoter_did text primary key,
  legal_name text not null check (length(trim(legal_name)) between 2 and 120),
  verified_by text not null check (verified_by <> promoter_did),
  verified_at timestamptz not null default now(),
  revoked_at timestamptz
);

create table public.live_payout_destinations (
  id uuid primary key default gen_random_uuid(),
  promoter_did text not null references public.live_payout_identities(promoter_did),
  beneficiary_name text not null,
  bank_name text not null,
  last_four text not null check (last_four ~ '^[0-9]{4}$'),
  recipient_code text not null check (recipient_code ~ '^RCP_[A-Za-z0-9]{1,80}$'),
  verified_at timestamptz not null default now(),
  replaced_at timestamptz,
  unique(id,promoter_did)
);
create unique index live_payout_current_destination on public.live_payout_destinations(promoter_did) where replaced_at is null;

create table public.live_payout_requests (
  id uuid primary key,
  promoter_did text not null,
  destination_id uuid not null,
  amount_kobo integer not null check (amount_kobo between 5000 and 1000000000),
  status text not null default 'pending' check (status in ('pending','approved','processing','completed','failed','reversed','rejected','cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz,
  reviewed_by text,
  review_note text,
  sent_by text,
  last_submission_at timestamptz,
  provider_status text,
  transfer_code text unique,
  foreign key(destination_id,promoter_did) references public.live_payout_destinations(id,promoter_did)
);
create index live_payout_request_promoter on public.live_payout_requests(promoter_did,created_at desc,id);
create index live_payout_request_queue on public.live_payout_requests(status,created_at,id);

alter table public.live_ticket_settlements enable row level security;
alter table public.live_payout_identities enable row level security;
alter table public.live_payout_destinations enable row level security;
alter table public.live_payout_requests enable row level security;
revoke all on public.live_ticket_settlements,public.live_payout_identities,public.live_payout_destinations,public.live_payout_requests from public,anon,authenticated,service_role;
grant select,insert on public.live_ticket_settlements,public.live_payout_destinations,public.live_payout_requests to service_role;
grant update (adjustment_pending) on public.live_ticket_settlements to service_role;
grant select on public.live_payout_identities to service_role;
grant update (replaced_at) on public.live_payout_destinations to service_role;
grant update (status,updated_at,reviewed_by,review_note,sent_by,last_submission_at,provider_status,transfer_code) on public.live_payout_requests to service_role;

create function public.outsyd_live_payout_identity_matches(p_did text,p_beneficiary text)
returns boolean language sql stable security invoker set search_path='' as $$
  select public.outsyd_organizer_approved(p_did,'live') and not public.outsyd_member_deactivated(p_did,false) and exists (
    select from public.live_payout_identities identity
    join public.profiles profile on profile.privy_did=identity.promoter_did
    where identity.promoter_did=p_did and identity.revoked_at is null
      and public.outsyd_payout_name_key(identity.legal_name)=public.outsyd_payout_name_key(profile.details->>'fullName')
      and (p_beneficiary is null or public.outsyd_payout_name_key(identity.legal_name)=public.outsyd_payout_name_key(p_beneficiary))
  );
$$;

create function public.outsyd_live_payout_balance(p_did text)
returns table(cleared_kobo bigint,reserved_kobo bigint,paid_kobo bigint,available_kobo bigint)
language sql stable security invoker set search_path='' as $$
  with cleared as (
    select coalesce(sum(greatest(0,position.gross_sales_kobo-position.refunded_kobo-position.commission_kobo-position.processing_fee_kobo)),0)::bigint as amount
    from public.ticket_finance_positions position join public.live_ticket_settlements settlement using(order_id)
    where position.promoter_did=p_did and position.domain='live' and position.financial_status='awaiting_settlement'
      and not settlement.adjustment_pending
  ), requests as (
    select coalesce(sum(amount_kobo) filter(where status in ('pending','approved','processing')),0) as reserved,
      coalesce(sum(amount_kobo) filter(where status='completed'),0) as paid
    from public.live_payout_requests where promoter_did=p_did
  )
  select cleared.amount,requests.reserved,requests.paid,greatest(0,cleared.amount-requests.reserved-requests.paid)
  from cleared cross join requests;
$$;

create function public.outsyd_post_live_ticket_settlement(p_order uuid,p_batch text,p_settled timestamptz,p_amount integer,p_fee integer)
returns void language plpgsql security invoker set search_path='' as $$
declare recorded text;
begin
  if not exists (select from public.ticket_finance_positions position join public.orders purchase on purchase.id=position.order_id
    where position.order_id=p_order and position.domain='live' and position.policy_version='ngn-ticket-commission-v1'
      and purchase.status='paid' and purchase.paid_at<=p_settled
      and position.gross_sales_kobo=p_amount and position.processing_fee_kobo=p_fee) then
    raise exception 'Settlement does not match a confirmed live ticket charge.';
  end if;
  insert into public.live_ticket_settlements(order_id,provider_batch,settled_at) values(p_order,p_batch,p_settled) on conflict do nothing;
  select provider_batch into strict recorded from public.live_ticket_settlements where order_id=p_order;
  if recorded is distinct from p_batch then raise exception 'Charge is already linked to another settlement.'; end if;
end;
$$;

create function public.outsyd_live_settlement_adjustment(p_order uuid,p_pending boolean)
returns void language plpgsql security invoker set search_path='' as $$
declare promoter text;
begin
  select promoter_did into promoter from public.ticket_finance_orders where order_id=p_order and domain='live';
  if promoter is not null then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('live-payout:'||promoter,514));
  end if;
  update public.live_ticket_settlements set adjustment_pending=p_pending where order_id=p_order;
end;
$$;

create function public.outsyd_save_live_payout_destination(p_did text,p_beneficiary text,p_bank text,p_last_four text,p_recipient text)
returns uuid language plpgsql security invoker set search_path='' as $$
declare destination uuid;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('live-payout:'||p_did,514));
  if not public.outsyd_live_payout_identity_matches(p_did,p_beneficiary) then
    raise exception 'Your verified legal name, Outsyd profile name and bank account name must match.';
  end if;
  if exists (select from public.live_payout_requests where promoter_did=p_did and status in ('pending','approved','processing')) then
    raise exception 'Resolve your open payment request before changing bank accounts.';
  end if;
  update public.live_payout_destinations set replaced_at=now() where promoter_did=p_did and replaced_at is null;
  insert into public.live_payout_destinations(promoter_did,beneficiary_name,bank_name,last_four,recipient_code)
    values(p_did,p_beneficiary,p_bank,p_last_four,p_recipient) returning id into destination;
  return destination;
end;
$$;

create function public.outsyd_request_live_payout(p_did text,p_id uuid,p_destination uuid,p_amount integer)
returns text language plpgsql security invoker set search_path='' as $$
declare previous public.live_payout_requests; available bigint;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('live-payout:'||p_did,514));
  select * into previous from public.live_payout_requests where id=p_id;
  if found then
    if previous.promoter_did<>p_did or previous.destination_id<>p_destination or previous.amount_kobo<>p_amount then
      raise exception 'This payment request reference is already in use.';
    end if;
    return previous.status;
  end if;
  if not exists (select from public.live_payout_destinations where id=p_destination and promoter_did=p_did and replaced_at is null
    and public.outsyd_live_payout_identity_matches(p_did,beneficiary_name)) then raise exception 'Verify your bank account and legal name first.'; end if;
  if p_amount is null or p_amount not between 5000 and 1000000000 then raise exception 'Live payment requests must be between NGN 50 and NGN 10,000,000.'; end if;
  select available_kobo into available from public.outsyd_live_payout_balance(p_did);
  if p_amount>available then raise exception 'The request exceeds your available settled balance.'; end if;
  insert into public.live_payout_requests(id,promoter_did,destination_id,amount_kobo) values(p_id,p_did,p_destination,p_amount);
  return 'pending';
end;
$$;

create function public.outsyd_manage_live_payout(p_actor text,p_id uuid,p_action text,p_note text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare request public.live_payout_requests; destination public.live_payout_destinations; covered boolean;
begin
  select * into request from public.live_payout_requests where id=p_id;
  if not found then raise exception 'Payment request not found.'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('live-payout:'||request.promoter_did,514));
  select * into strict request from public.live_payout_requests where id=p_id for update;
  if request.promoter_did=p_actor then raise exception 'Another finance admin must review your own payment request.'; end if;
  select * into strict destination from public.live_payout_destinations where id=request.destination_id;
  if p_action in ('approved','send','retry','confirm') then
    select cleared_kobo>=reserved_kobo+paid_kobo into covered from public.outsyd_live_payout_balance(request.promoter_did);
    if not covered or destination.replaced_at is not null or not public.outsyd_live_payout_identity_matches(request.promoter_did,destination.beneficiary_name) then
      raise exception 'The request needs a verified destination and sufficient settled funds.';
    end if;
  end if;
  if p_action in ('approved','rejected') and request.status='pending' then
    update public.live_payout_requests set status=p_action,updated_at=now(),reviewed_by=p_actor,review_note=nullif(trim(p_note),'') where id=p_id;
    return jsonb_build_object('status',p_action);
  elsif p_action='cancel' and request.status='approved' then
    update public.live_payout_requests set status='cancelled',updated_at=now() where id=p_id;
    return jsonb_build_object('status','cancelled');
  elsif (p_action='send' and request.status='approved') or (p_action='retry' and request.status='processing' and request.provider_status is null
    and request.last_submission_at<now()-interval '1 minute') then
    update public.live_payout_requests set status='processing',updated_at=now(),sent_by=p_actor,last_submission_at=now() where id=p_id;
    return jsonb_build_object('status','processing','amount',request.amount_kobo,'recipient',destination.recipient_code);
  elsif p_action='confirm' and request.status='processing' and request.provider_status='otp' and request.transfer_code is not null then
    return jsonb_build_object('status','processing','transferCode',request.transfer_code);
  end if;
  raise exception 'The request changed. Refresh the finance queue before trying again.';
end;
$$;

create function public.outsyd_record_live_transfer(p_id uuid,p_recipient text,p_amount integer,p_code text,p_status text)
returns text language plpgsql security invoker set search_path='' as $$
declare request public.live_payout_requests; next_state text;
begin
  select * into request from public.live_payout_requests where id=p_id for update;
  if not found or request.status not in ('processing','completed','failed','reversed') or request.amount_kobo is distinct from p_amount
    or not exists(select from public.live_payout_destinations where id=request.destination_id and recipient_code=p_recipient)
    or p_code is null or p_code !~ '^TRF_[A-Za-z0-9]{1,80}$' or (request.transfer_code is not null and request.transfer_code<>p_code) then
    raise exception 'Verified Paystack transfer does not match the live payment request.';
  end if;
  next_state := case when p_status='reversed' then 'reversed' when p_status='success' then 'completed'
    when p_status in ('failed','abandoned') then 'failed' else 'processing' end;
  if request.status='reversed' or (request.status='completed' and next_state<>'reversed') or (request.status='failed' and next_state='processing') then
    return request.status;
  end if;
  update public.live_payout_requests set status=next_state,provider_status=p_status,transfer_code=p_code,updated_at=now() where id=p_id;
  return next_state;
end;
$$;

create function public.outsyd_live_payout_workspace(p_did text)
returns jsonb language sql stable security invoker set search_path='' as $$
  select jsonb_build_object('domain','live','minimumKobo',5000,'feeKobo',0,'transfersEnabled',true,
    'identityReady',public.outsyd_live_payout_identity_matches(p_did,null),'availableKobo',balance.available_kobo::text,
    'reservedKobo',balance.reserved_kobo::text,'paidKobo',balance.paid_kobo::text,
    'destination',(select jsonb_build_object('id',id,'beneficiary',beneficiary_name,'bank',bank_name,'lastFour',last_four,
      'transferReady',public.outsyd_live_payout_identity_matches(p_did,beneficiary_name))
      from public.live_payout_destinations where promoter_did=p_did and replaced_at is null),
    'requests',coalesce((select jsonb_agg(jsonb_build_object('id',request.id,'status',request.status,'amountKobo',request.amount_kobo,
      'createdAt',request.created_at,'updatedAt',request.updated_at,'bank',destination.bank_name,'lastFour',destination.last_four,
      'reference',case when request.last_submission_at is not null then 'out-live-pay-'||request.id end) order by request.created_at desc,request.id)
      from (select * from public.live_payout_requests where promoter_did=p_did order by created_at desc,id limit 25) request
      join public.live_payout_destinations destination on destination.id=request.destination_id),'[]'::jsonb))
  from public.outsyd_live_payout_balance(p_did) balance where public.outsyd_organizer_approved(p_did,'live');
$$;

revoke all on function public.outsyd_live_payout_identity_matches(text,text),public.outsyd_live_payout_balance(text),
  public.outsyd_post_live_ticket_settlement(uuid,text,timestamptz,integer,integer),public.outsyd_save_live_payout_destination(text,text,text,text,text),
  public.outsyd_request_live_payout(text,uuid,uuid,integer),public.outsyd_manage_live_payout(text,uuid,text,text),
  public.outsyd_record_live_transfer(uuid,text,integer,text,text),public.outsyd_live_payout_workspace(text) from public,anon,authenticated;
grant execute on function public.outsyd_live_payout_identity_matches(text,text),public.outsyd_live_payout_balance(text),
  public.outsyd_post_live_ticket_settlement(uuid,text,timestamptz,integer,integer),public.outsyd_save_live_payout_destination(text,text,text,text,text),
  public.outsyd_request_live_payout(text,uuid,uuid,integer),public.outsyd_manage_live_payout(text,uuid,text,text),
  public.outsyd_record_live_transfer(uuid,text,integer,text,text),public.outsyd_live_payout_workspace(text) to service_role;
revoke all on function public.outsyd_live_settlement_adjustment(uuid,boolean) from public,anon,authenticated;
grant execute on function public.outsyd_live_settlement_adjustment(uuid,boolean) to service_role;

create or replace function public.outsyd_limit_request(p_did text,p_test boolean,p_action text)
returns integer language plpgsql security invoker set search_path='' as $$
declare
  seconds_now numeric := extract(epoch from clock_timestamp());
  current_window bigint := floor(seconds_now / 60);
  window_limit integer := case p_action
    when 'checkout' then 16
    when 'payout-bank' then 5
    when 'payment-verify' then 40
    when 'subscription' then 16
    when 'ticket-entry' then 30
    when 'wallet-lookup' then 60
    when 'image-upload' then 12
    when 'promoter-edit' then 60
    when 'check-in' then 120
  end;
begin
  if window_limit is null or p_test is null or p_did is null or length(p_did) not between 11 and 200 then
    raise exception 'Invalid request limit scope';
  end if;

  insert into public.outsyd_request_limits as limits(privy_did,is_test,action,window_number,request_count)
  values (p_did,p_test,p_action,current_window,1)
  on conflict (privy_did,is_test,action) do update set
    window_number=excluded.window_number,
    request_count=case when limits.window_number=excluded.window_number then limits.request_count+1 else 1 end
  where limits.window_number<excluded.window_number or
    (limits.window_number=excluded.window_number and limits.request_count<window_limit);

  if found then return 0; end if;
  return greatest(1,ceil((current_window+1)*60-extract(epoch from clock_timestamp()))::integer);
end;
$$;
