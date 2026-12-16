alter table public.web_push_subscriptions
  add column device_label text check (char_length(device_label) between 1 and 48),
  add column last_seen_at timestamptz;

create function public.outsyd_sync_notification_device(
  p_domain text, p_did text, p_endpoint text, p_p256dh text, p_auth text, p_city text, p_label text, p_enable boolean
) returns uuid language plpgsql security invoker set search_path = '' as $$
declare device_id uuid;
begin
  if p_enable then
    if not public.outsyd_bind_web_push(p_domain,p_did,p_endpoint,p_p256dh,p_auth,p_city) then
      return null;
    end if;
  end if;

  update public.web_push_subscriptions as subscription
  set p256dh=p_p256dh, auth=p_auth, home_city=coalesce(p_city,subscription.home_city),
    device_label=p_label, last_seen_at=now()
  where subscription.domain=p_domain and subscription.privy_did=p_did and subscription.endpoint=p_endpoint
  returning subscription.id into device_id;

  return device_id;
end;
$$;

revoke all on function public.outsyd_sync_notification_device(text,text,text,text,text,text,text,boolean) from public,anon,authenticated;
grant execute on function public.outsyd_sync_notification_device(text,text,text,text,text,text,text,boolean) to service_role;
