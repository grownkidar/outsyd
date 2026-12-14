create function public.claim_outsyd_ticket(p_lease uuid,p_chain integer,p_contract text,p_test boolean)
returns setof public.tickets language plpgsql security invoker set search_path = '' as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(81778374);
  if exists (select from public.tickets where chain_id=p_chain and lease_until>now())
    or exists (select from public.ticket_transfers tr join public.tickets t on t.id=tr.ticket_id
      where t.chain_id=p_chain and tr.status='pending' and (tr.lease_until>now() or tr.tx_raw is not null)) then return;
  end if;
  return query
    update public.tickets t set lease_token=p_lease,lease_until=now()+interval '90 seconds',attempts=attempts+1
    where t.id=(select job.id from public.tickets job
      join public.orders purchase on purchase.id=job.order_id
      join public.ticket_types tier on tier.id=purchase.ticket_type_id
      join public.events event on event.id=tier.event_id
      where job.chain_id=p_chain and job.contract_address=p_contract and event.is_test=p_test
      and job.minted_at is null and job.retry_after<=now()
      and (job.mint_raw is not null or not exists (select from public.tickets inflight
        where inflight.chain_id=p_chain and inflight.mint_raw is not null))
      order by job.retry_after,job.created_at limit 1 for update of job skip locked)
    returning t.*;
end;
$$;

create function public.claim_outsyd_transfer(p_lease uuid,p_chain integer,p_contract text,p_test boolean)
returns setof public.ticket_transfers language plpgsql security invoker set search_path = '' as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(81778374);
  if exists (select from public.tickets where chain_id=p_chain and (lease_until>now() or mint_raw is not null))
    or exists (select from public.ticket_transfers tr join public.tickets t on t.id=tr.ticket_id
      where t.chain_id=p_chain and tr.status='pending' and tr.lease_until>now()) then return;
  end if;
  return query
    update public.ticket_transfers tr set lease_token=p_lease,lease_until=now()+interval '90 seconds'
    where tr.id=(select job.id from public.ticket_transfers job join public.tickets t on t.id=job.ticket_id
      join public.orders purchase on purchase.id=t.order_id
      join public.ticket_types tier on tier.id=purchase.ticket_type_id
      join public.events event on event.id=tier.event_id
      where t.chain_id=p_chain and t.contract_address=p_contract and event.is_test=p_test and job.status='pending' and job.retry_after<=now()
      and (job.tx_raw is not null or not exists (select from public.ticket_transfers inflight
        join public.tickets queued on queued.id=inflight.ticket_id
        where queued.chain_id=p_chain and inflight.status='pending' and inflight.tx_raw is not null))
      order by job.retry_after,job.created_at limit 1 for update of job skip locked)
    returning tr.*;
end;
$$;

revoke execute on function public.claim_outsyd_ticket(uuid,integer,text,boolean),public.claim_outsyd_transfer(uuid,integer,text,boolean)
  from public,anon,authenticated;
grant execute on function public.claim_outsyd_ticket(uuid,integer,text,boolean),public.claim_outsyd_transfer(uuid,integer,text,boolean)
  to service_role;
