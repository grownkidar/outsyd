create table public.outsyd_request_limits (
  privy_did text not null,
  is_test boolean not null,
  action text not null,
  window_number bigint not null,
  request_count integer not null check (request_count > 0),
  primary key (privy_did,is_test,action)
);

alter table public.outsyd_request_limits enable row level security;
revoke all on public.outsyd_request_limits from public,anon,authenticated,service_role;
grant select,insert,update on public.outsyd_request_limits to service_role;

create function public.outsyd_limit_request(p_did text,p_test boolean,p_action text)
returns integer language plpgsql security invoker set search_path='' as $$
declare
  seconds_now numeric := extract(epoch from clock_timestamp());
  current_window bigint := floor(seconds_now / 60);
  window_limit integer := case p_action
    when 'checkout' then 16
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

revoke all on function public.outsyd_limit_request(text,boolean,text) from public,anon,authenticated;
grant execute on function public.outsyd_limit_request(text,boolean,text) to service_role;

-- Finance migrations can be installed after workspace account isolation on existing projects.
do $$
declare
  gate record;
  definition text;
  updated_definition text;
  member_predicate constant text := 'exists[[:space:]]*\([[:space:]]*select from public\.member_settings where privy_did=p_did and deactivated_at is not null[[:space:]]*\)';
begin
  for gate in select * from (values
    ('public.outsyd_promoter_earnings(text,text,uuid,integer)', 'p_domain=''test'''),
    ('public.outsyd_test_payout_eligible(text)', 'true')
  ) as workspace_gates(signature,is_test) loop
    definition := pg_get_functiondef(gate.signature::regprocedure);
    if position('outsyd_member_deactivated' in definition)>0 then continue; end if;
    updated_definition := regexp_replace(definition,member_predicate,format('public.outsyd_member_deactivated(p_did,%s)',gate.is_test));
    if updated_definition=definition then raise exception 'Unexpected account predicate in %',gate.signature; end if;
    execute updated_definition;
  end loop;
end;
$$;
