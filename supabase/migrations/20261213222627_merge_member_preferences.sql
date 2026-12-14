create function public.merge_outsyd_member_preferences(p_did text,p_preferences jsonb)
returns jsonb language sql security invoker set search_path = '' as $$
  insert into public.member_settings as current_settings (privy_did,preferences)
    values (p_did,p_preferences)
    on conflict (privy_did) do update
      set preferences = current_settings.preferences || excluded.preferences
      where current_settings.deactivated_at is null
    returning current_settings.preferences;
$$;

revoke execute on function public.merge_outsyd_member_preferences(text,jsonb) from public,anon,authenticated;
grant execute on function public.merge_outsyd_member_preferences(text,jsonb) to service_role;
