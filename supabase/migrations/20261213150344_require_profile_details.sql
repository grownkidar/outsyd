-- Preserve older rows until the account owner supplies the missing details.
-- The app asks those owners to complete onboarding before checkout.
alter table public.profiles add constraint profiles_required_personal_details check (
  coalesce(jsonb_typeof(details->'address'),'') = 'string'
  and coalesce(char_length(btrim(details->>'address')),0) between 1 and 240
  and coalesce(jsonb_typeof(details->'city'),'') = 'string'
  and coalesce(char_length(btrim(details->>'city')),0) between 1 and 100
  and coalesce(details->>'gender','') in ('male','female','nonbinary')
  and case
    when details->>'dateOfBirth' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
      and pg_input_is_valid(details->>'dateOfBirth','date')
    then (details->>'dateOfBirth')::date between date '1900-01-01' and (now() at time zone 'Africa/Lagos')::date
    else false
  end
) not valid;
