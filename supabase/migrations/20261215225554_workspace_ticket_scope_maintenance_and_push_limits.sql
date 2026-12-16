create function public.outsyd_guard_checkout_maintenance()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare paused boolean;
begin
  select maintenance.active into paused
  from public.ticket_types tier
  join public.events event on event.id=tier.event_id
  join public.workspace_maintenance maintenance on maintenance.domain=(case when event.is_test then 'test' else 'live' end)
  where tier.id=new.ticket_type_id
  for share of maintenance;

  if paused then
    raise sqlstate 'PT503' using message='New ticket purchases are paused while Outsyd is in maintenance.';
  end if;
  return new;
end;
$$;

revoke all on function public.outsyd_guard_checkout_maintenance() from public,anon,authenticated;
grant execute on function public.outsyd_guard_checkout_maintenance() to service_role;

create trigger outsyd_guard_checkout_maintenance before insert on public.orders
for each row when (new.status='pending' and new.method in ('card','bank_transfer','eth'))
execute function public.outsyd_guard_checkout_maintenance();

create index web_push_subscriptions_account on public.web_push_subscriptions (domain,privy_did);

create or replace function public.outsyd_bind_web_push(p_domain text,p_did text,p_endpoint text,p_p256dh text,p_auth text,p_city text)
returns boolean language plpgsql security invoker set search_path = '' as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(pg_catalog.jsonb_build_array(p_domain,p_did)::text,361));

  update public.web_push_subscriptions
  set p256dh=p_p256dh,auth=p_auth,home_city=coalesce(p_city,home_city)
  where endpoint=p_endpoint and domain=p_domain and privy_did=p_did;
  if found then return true; end if;

  if exists (select 1 from public.web_push_subscriptions where endpoint=p_endpoint) then
    return false;
  end if;

  if (select count(*) from public.web_push_subscriptions where domain=p_domain and privy_did=p_did) >= 5 then
    raise sqlstate 'PT409' using message='This account has five devices registered for notifications in this workspace. Turn off notifications on one before adding another.';
  end if;

  insert into public.web_push_subscriptions (domain,privy_did,endpoint,p256dh,auth,home_city)
  values (p_domain,p_did,p_endpoint,p_p256dh,p_auth,p_city)
  on conflict (endpoint) do nothing;
  return found;
end;
$$;
