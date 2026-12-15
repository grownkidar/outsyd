-- Paystack sandbox only. A transfer attempt is tied to the approved amount and verified bank snapshot.
create table public.test_payout_recipients (
  destination_id uuid primary key references public.test_payout_destinations(id),
  recipient_code text not null check (recipient_code ~ '^RCP_[a-zA-Z0-9]{1,80}$')
);

create table public.test_payout_transfers (
  payout_id uuid primary key references public.test_payout_requests(id),
  reference text generated always as ('out-test-pay-'||payout_id::text) stored unique,
  started_by text not null,
  created_at timestamptz not null default now(),
  last_submission_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  status text not null default 'processing' check (status in ('processing','completed','failed','reversed')),
  provider_status text check (provider_status ~ '^[a-z_]{1,40}$'),
  transfer_code text check (transfer_code ~ '^TRF_[a-zA-Z0-9]{1,80}$'),
  completed_at timestamptz,
  reversed_at timestamptz
);

alter table public.test_payout_requests add column cancelled_at timestamptz, add column cancelled_by text,
  add check (cancelled_at is null and cancelled_by is null
    or status='approved' and cancelled_at is not null and cancelled_by is not null);

alter table public.test_payout_recipients enable row level security;
alter table public.test_payout_transfers enable row level security;
revoke all on public.test_payout_recipients,public.test_payout_transfers from public,anon,authenticated,service_role;
grant select,insert on public.test_payout_recipients,public.test_payout_transfers to service_role;
grant update (status,provider_status,transfer_code,last_submission_at,updated_at,completed_at,reversed_at) on public.test_payout_transfers to service_role;
grant update (cancelled_at,cancelled_by) on public.test_payout_requests to service_role;

create function public.outsyd_test_payout_name_matches(p_did text,p_beneficiary text)
returns boolean language sql stable security invoker set search_path='' as $$
  select public.outsyd_test_payout_eligible(p_did) and exists (
    select from public.profiles where privy_did=p_did
    and public.outsyd_payout_name_key(details->>'fullName')=public.outsyd_payout_name_key(p_beneficiary)
  )
$$;

create function public.outsyd_save_test_transfer_destination(
  p_did text,p_beneficiary text,p_bank text,p_last_four text,p_recipient text
)
returns uuid language plpgsql security invoker set search_path='' as $$
declare
  destination uuid;
begin
  destination := public.outsyd_save_test_payout_destination(p_did,p_beneficiary,p_bank,p_last_four);
  insert into public.test_payout_recipients (destination_id,recipient_code) values (destination,p_recipient);
  return destination;
end
$$;

create view public.test_payout_request_status with (security_invoker=true) as
select request.id,request.promoter_did,request.amount_kobo,request.created_at,request.review_note,
  coalesce(transfer.updated_at,request.cancelled_at,request.reviewed_at) as updated_at,
  coalesce(transfer.status,case when request.cancelled_at is not null then 'cancelled' else request.status end) as status,
  destination.beneficiary_name,destination.bank_name,destination.last_four,transfer.reference,transfer.provider_status,
  recipient.destination_id is not null and destination.replaced_at is null as can_send
from public.test_payout_requests request join public.test_payout_destinations destination on destination.id=request.destination_id
left join public.test_payout_recipients recipient on recipient.destination_id=request.destination_id
left join public.test_payout_transfers transfer on transfer.payout_id=request.id;

revoke all on public.test_payout_request_status from public,anon,authenticated,service_role;
grant select on public.test_payout_request_status to service_role;

-- reserved_kobo is the total obligation used by the reviewer, including money already sent.
create or replace function public.outsyd_test_payout_balance(p_did text)
returns table(cleared_kobo bigint,reserved_kobo bigint,available_kobo bigint)
language sql stable security invoker set search_path='' as $$
  with funds as (
    select coalesce(sum(least(clearance.cleared_kobo,greatest(0,position.gross_sales_kobo-position.refunded_kobo
      -position.commission_kobo-clearance.promoter_processing_fee_kobo))),0)::bigint as cleared
    from public.ticket_finance_positions position join public.test_payout_clearances clearance using (order_id)
    where position.promoter_did=p_did and position.domain='test' and position.financial_status='awaiting_settlement'
      and clearance.disposition='retained' and clearance.promoter_processing_fee_kobo<=position.processing_fee_kobo
  ), reservations as (
    select coalesce(sum(amount_kobo),0) as reserved from public.test_payout_request_status
    where promoter_did=p_did and status in ('pending','approved','processing','completed')
  )
  select cleared,reserved,greatest(0,cleared-reserved) from funds cross join reservations
$$;

create or replace function public.outsyd_test_payout_workspace(p_did text)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare
  result jsonb;
  paid bigint;
begin
  if not public.outsyd_test_payout_eligible(p_did) then return null; end if;
  select coalesce(sum(amount_kobo),0) into paid from public.test_payout_request_status
  where promoter_did=p_did and status='completed';
  select jsonb_build_object(
    'availableKobo',balance.available_kobo::text,'reservedKobo',(balance.reserved_kobo-paid)::text,
    'paidKobo',paid::text,'minimumKobo',100000,'feeKobo',0,
    'destination',(select jsonb_build_object('id',destination.id,'beneficiary',destination.beneficiary_name,
      'bank',destination.bank_name,'lastFour',destination.last_four,'transferReady',recipient.destination_id is not null)
      from public.test_payout_destinations destination
      left join public.test_payout_recipients recipient on recipient.destination_id=destination.id
      where destination.promoter_did=p_did and destination.replaced_at is null
      and public.outsyd_test_payout_name_matches(p_did,destination.beneficiary_name)),
    'requests',coalesce((select jsonb_agg(jsonb_build_object('id',request.id,'status',request.status,
      'amountKobo',request.amount_kobo,'createdAt',request.created_at,'updatedAt',request.updated_at,'reference',request.reference,
      'bank',request.bank_name,'lastFour',request.last_four) order by request.created_at desc,request.id)
      from (select * from public.test_payout_request_status where promoter_did=p_did order by created_at desc,id limit 25) request),'[]'::jsonb)
  ) into result from public.outsyd_test_payout_balance(p_did) balance;
  return result;
end
$$;

create function public.outsyd_prepare_test_payout_transfer(p_actor text,p_id uuid,p_retry boolean default false)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  request public.test_payout_requests;
  destination public.test_payout_destinations;
  transfer public.test_payout_transfers;
  recipient text;
  profile_name text;
  sufficient boolean;
begin
  select * into request from public.test_payout_requests where id=p_id;
  if not found then raise exception 'Test payment request not found.'; end if;
  if p_actor is null or p_actor=request.promoter_did then raise exception 'A finance reviewer cannot send their own payment request.'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('test-payouts:'||request.promoter_did,514));
  select * into strict request from public.test_payout_requests where id=p_id for update;
  if request.status<>'approved' or request.cancelled_at is not null then raise exception 'Approve this test request before sending it.'; end if;

  select * into transfer from public.test_payout_transfers where payout_id=p_id;
  select recipient_code into recipient from public.test_payout_recipients where destination_id=request.destination_id;
  if transfer.payout_id is not null and p_retry is not true then
    return jsonb_build_object('reference',transfer.reference,'recipient',recipient,'amount',request.amount_kobo,'start',false);
  end if;
  if p_retry is true and (transfer.payout_id is null or transfer.status<>'processing' or transfer.transfer_code is not null
    or transfer.last_submission_at>now()-interval '1 minute') then
    raise exception 'This transfer already has a Paystack record or was attempted in the last minute.';
  end if;

  if not public.outsyd_test_payout_eligible(request.promoter_did) then raise exception 'The promoter is ineligible for test payouts.'; end if;
  select details->>'fullName' into profile_name from public.profiles where privy_did=request.promoter_did for share;
  select * into destination from public.test_payout_destinations where id=request.destination_id and replaced_at is null;
  if destination.id is null or public.outsyd_payout_name_key(profile_name) is distinct from public.outsyd_payout_name_key(destination.beneficiary_name) then
    raise exception 'The verified bank destination changed. Cancel the unsent request before the promoter submits another.';
  end if;
  if recipient is null then raise exception 'The promoter must verify their bank account for sandbox transfers.'; end if;
  select cleared_kobo>=reserved_kobo into sufficient from public.outsyd_test_payout_balance(request.promoter_did);
  if not sufficient then raise exception 'Cleared funds no longer cover the reserved requests.'; end if;

  if p_retry is true then
    update public.test_payout_transfers set last_submission_at=now() where payout_id=p_id returning * into transfer;
  else
    insert into public.test_payout_transfers (payout_id,started_by) values (p_id,p_actor) returning * into transfer;
  end if;
  return jsonb_build_object('reference',transfer.reference,'recipient',recipient,'amount',request.amount_kobo,'start',true);
end
$$;

create function public.outsyd_cancel_unsent_test_payout(p_actor text,p_id uuid)
returns text language plpgsql security invoker set search_path='' as $$
declare
  request public.test_payout_requests;
begin
  select * into request from public.test_payout_requests where id=p_id;
  if not found then raise exception 'Test payment request not found.'; end if;
  if p_actor is null or p_actor=request.promoter_did then raise exception 'A finance reviewer cannot cancel their own payment request.'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('test-payouts:'||request.promoter_did,514));
  select * into strict request from public.test_payout_requests where id=p_id for update;
  if request.status<>'approved' or exists (select from public.test_payout_transfers where payout_id=p_id) then
    raise exception 'Only approved requests with no transfer attempt can be cancelled.';
  end if;
  update public.test_payout_requests set cancelled_at=now(),cancelled_by=p_actor where id=p_id and cancelled_at is null;
  return 'cancelled';
end
$$;

create function public.outsyd_record_test_payout_transfer(
  p_reference text,p_domain text,p_amount integer,p_recipient text,p_transfer_code text,p_provider_status text
)
returns text language plpgsql security invoker set search_path='' as $$
declare
  request public.test_payout_requests;
  transfer public.test_payout_transfers;
  expected_recipient text;
  next_status text;
begin
  select * into transfer from public.test_payout_transfers where reference=p_reference;
  if not found then return null; end if;
  select * into strict request from public.test_payout_requests where id=transfer.payout_id;
  select recipient_code into strict expected_recipient from public.test_payout_recipients where destination_id=request.destination_id;
  if p_domain is distinct from 'test' or p_amount is distinct from request.amount_kobo or p_recipient is distinct from expected_recipient
    or p_transfer_code is null or p_provider_status is null then raise exception 'The Paystack transfer does not match the test request.'; end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('test-payouts:'||request.promoter_did,514));
  select * into strict transfer from public.test_payout_transfers where reference=p_reference for update;
  if transfer.transfer_code is not null and transfer.transfer_code<>p_transfer_code then
    raise exception 'The Paystack transfer does not match the test request.';
  end if;
  next_status := case p_provider_status when 'success' then 'completed' when 'failed' then 'failed'
    when 'reversed' then 'reversed' else 'processing' end;
  if transfer.status='reversed' or (transfer.status in ('completed','failed') and next_status<>'reversed')
    or transfer.status=next_status and transfer.provider_status=p_provider_status then return transfer.status; end if;

  update public.test_payout_transfers set status=next_status,provider_status=p_provider_status,transfer_code=p_transfer_code,updated_at=now(),
    completed_at=case when next_status='completed' then now() else completed_at end,
    reversed_at=case when next_status='reversed' then now() else reversed_at end where reference=p_reference;
  return next_status;
end
$$;

revoke execute on function public.outsyd_test_payout_name_matches(text,text),
  public.outsyd_save_test_transfer_destination(text,text,text,text,text),public.outsyd_prepare_test_payout_transfer(text,uuid,boolean),
  public.outsyd_cancel_unsent_test_payout(text,uuid),public.outsyd_record_test_payout_transfer(text,text,integer,text,text,text)
  from public,anon,authenticated;
grant execute on function public.outsyd_test_payout_name_matches(text,text),
  public.outsyd_save_test_transfer_destination(text,text,text,text,text),public.outsyd_prepare_test_payout_transfer(text,uuid,boolean),
  public.outsyd_cancel_unsent_test_payout(text,uuid),public.outsyd_record_test_payout_transfer(text,text,integer,text,text,text)
  to service_role;
