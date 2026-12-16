alter table public.events add column created_at timestamptz;
alter table public.events alter column created_at set default now();

create index promoter_events_newest on public.events
  (promoter_did,is_test,created_at desc nulls last,published_at desc nulls last,starts_at desc,id);

alter table public.member_settings
  add column test_read_through timestamptz,
  add column test_deactivated_at timestamptz;

create function public.outsyd_member_deactivated(p_did text,p_test boolean)
returns boolean language sql stable security invoker set search_path='' as $$
  select exists (
    select from public.member_settings as settings where settings.privy_did=p_did
      and (case when p_test then settings.test_deactivated_at else settings.deactivated_at end) is not null
  );
$$;

create function public.outsyd_change_member_state(p_did text,p_test boolean,p_action text)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
  if p_test is null or p_action is null or p_action not in ('read','deactivate','reactivate') then
    raise exception 'Invalid activity update.';
  end if;

  insert into public.member_settings (privy_did) values (p_did) on conflict (privy_did) do nothing;

  update public.member_settings as settings
  set read_through=case when not p_test and p_action='read' then greatest(settings.read_through,now()) else settings.read_through end,
    test_read_through=case when p_test and p_action='read' then greatest(settings.test_read_through,now()) else settings.test_read_through end,
    deactivated_at=case when p_test or p_action='read' then settings.deactivated_at when p_action='deactivate' then now() end,
    test_deactivated_at=case when not p_test or p_action='read' then settings.test_deactivated_at when p_action='deactivate' then now() end
  where settings.privy_did=p_did and (p_action<>'read' or
    (case when p_test then settings.test_deactivated_at else settings.deactivated_at end) is null);

  return found;
end;
$$;

create function public.merge_outsyd_member_preferences(p_did text,p_preferences jsonb,p_test boolean)
returns jsonb language sql security invoker set search_path='' as $$
  insert into public.member_settings as settings (privy_did,preferences) values (p_did,p_preferences)
  on conflict (privy_did) do update set preferences=settings.preferences || excluded.preferences
  where (case when p_test then settings.test_deactivated_at else settings.deactivated_at end) is null
  returning settings.preferences;
$$;

revoke all on function public.outsyd_member_deactivated(text,boolean),public.outsyd_change_member_state(text,boolean,text),
  public.merge_outsyd_member_preferences(text,jsonb,boolean) from public,anon,authenticated;
grant execute on function public.outsyd_member_deactivated(text,boolean),public.outsyd_change_member_state(text,boolean,text),
  public.merge_outsyd_member_preferences(text,jsonb,boolean) to service_role;

do $$
declare
  gate record;
  routine regprocedure;
  definition text;
  updated_definition text;
  member_predicate constant text := 'exists[[:space:]]*\([[:space:]]*select from public\.member_settings where privy_did=p_did and deactivated_at is not null[[:space:]]*\)';
begin
  for gate in select * from (values
    ('public.outsyd_pro_plan(text,text)', 'p_domain=''test'''),
    ('public.outsyd_promoter_plan(text,text)', 'p_domain=''test'''),
    ('public.outsyd_organizer_approved(text,text)', 'p_domain=''test'''),
    ('public.outsyd_select_free_plan(text,text)', 'p_domain=''test'''),
    ('public.outsyd_rate_event(uuid,text,boolean,integer)', 'p_test'),
    ('public.outsyd_promoter_earnings(text,text,uuid,integer)', 'p_domain=''test'''),
    ('public.outsyd_test_payout_eligible(text)', 'true')
  ) as workspace_gates(signature,is_test) loop
    routine := to_regprocedure(gate.signature);
    if routine is null then continue; end if;
    definition := pg_get_functiondef(routine);
    if position('deactivated_at' in definition)=0 then continue; end if;
    updated_definition := regexp_replace(definition,member_predicate,format('public.outsyd_member_deactivated(p_did,%s)',gate.is_test));
    if updated_definition=definition then raise exception 'Unexpected account predicate in %',gate.signature; end if;
    execute updated_definition;
  end loop;
end;
$$;

create function public.outsyd_member_ticket_index(
  p_did text, p_wallets text[], p_test boolean, p_at timestamptz, p_id uuid, p_limit integer, p_active_only boolean
) returns table (id uuid, at timestamptz)
language sql stable security invoker set search_path='' as $$
  with workspace_orders as not materialized (
    select purchase.id, purchase.privy_did, purchase.created_at, purchase.status
    from public.orders purchase
    join public.ticket_types tier on tier.id=purchase.ticket_type_id
    join public.events event on event.id=tier.event_id
    where event.is_test=p_test and (not p_active_only or (
      coalesce(event.ends_at,event.starts_at)>now() and purchase.status<>'payment_review'
      and (purchase.status<>'pending' or purchase.expires_at>now())
    ))
  ), records as (
    select purchase.id, purchase.created_at as at
    from workspace_orders purchase
    where purchase.privy_did=p_did and purchase.status<>'paid'

    union all

    select ticket.id, coalesce(received.confirmed_at,purchase.created_at) as at
    from public.tickets ticket
    join workspace_orders purchase on purchase.id=ticket.order_id
    left join lateral (
      select transfer.confirmed_at from public.ticket_transfers transfer
      where transfer.ticket_id=ticket.id and transfer.to_wallet=ticket.owner_wallet and transfer.confirmed_at is not null
      order by transfer.confirmed_at desc limit 1
    ) received on true
    where ticket.owner_did=p_did or (ticket.owner_did is null and ticket.owner_wallet=any(p_wallets))

    union all

    select transfer.id, transfer.confirmed_at as at
    from public.ticket_transfers transfer
    join public.tickets ticket on ticket.id=transfer.ticket_id
    join workspace_orders purchase on purchase.id=ticket.order_id
    where not p_active_only and transfer.from_did=p_did and transfer.status='confirmed' and transfer.confirmed_at is not null
  )
  select record.id, record.at from records record
  where p_at is null or (record.at,record.id)<(p_at,p_id)
  order by record.at desc, record.id desc
  limit least(101,greatest(1,p_limit));
$$;

revoke all on function public.outsyd_member_ticket_index(text,text[],boolean,timestamptz,uuid,integer,boolean) from public,anon,authenticated;
grant execute on function public.outsyd_member_ticket_index(text,text[],boolean,timestamptz,uuid,integer,boolean) to service_role;

create or replace function public.outsyd_member_ticket_history(
  p_did text, p_wallets text[], p_test boolean, p_at timestamptz, p_id uuid, p_limit integer
) returns table (id uuid, at timestamptz)
language sql stable security invoker set search_path='' as $$
  select * from public.outsyd_member_ticket_index(p_did,p_wallets,p_test,p_at,p_id,least(51,greatest(1,p_limit)),false);
$$;
