-- Refresh the sample catalog without replacing event, tier, order, or ticket IDs.
do $$
declare
  owner_id text;
  feature_slugs text[] := array['gallery-walk-at-dusk','island-december-sessions','mainland-live-room'];
  featured_ids uuid[];
  collectible_event uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended('outsyd-test-catalog-refresh',0));

  select privy_did into strict owner_id
  from public.promoter_profiles
  where lower(trim(name))='outsyd' and is_public;

  if public.outsyd_promoter_plan(owner_id,'test') is distinct from 'premium' then
    raise exception 'The public Outsyd account must have Premium access in the test workspace.';
  end if;

  select array_agg(id), (array_agg(id) filter (where slug=feature_slugs[1]))[1]
  into featured_ids,collectible_event
  from public.events
  where is_test and published and lower(trim(city))='lagos' and slug=any(feature_slugs)
    and (promoter_did is null or promoter_did=owner_id);

  if coalesce(cardinality(featured_ids),0)<>cardinality(feature_slugs) then
    raise exception 'The three Lagos test listings were not found under the expected ownership.';
  end if;

  update public.events as event set
    promoter_did=owner_id,
    city=case lower(trim(event.city))
      when 'lagos' then 'Lagos'
      when 'uyo' then 'Uyo'
      when 'abuja' then 'Abuja'
      when 'port harcourt' then 'Port Harcourt'
      else event.city end,
    image_url=case when event.image_url in ('','/assets/hero.jpg') then
      case lower(event.category)
        when 'music' then '/assets/music.jpg'
        when 'nightlife' then '/assets/nightlife.jpg'
        when 'tech' then '/assets/tech.jpg'
        when 'fitness' then '/assets/workout.jpg'
        else '/assets/culture.jpg' end
      else event.image_url end,
    featured=case when lower(trim(event.city))='lagos' then event.slug=any(feature_slugs) else event.featured end,
    promoter_featured=case when lower(trim(event.city))='lagos' then false else event.promoter_featured end,
    promoter_free_listing=false,
    ratings_enabled=event.slug<>feature_slugs[2],
    countdown_enabled=event.slug=feature_slugs[3] or event.countdown_enabled
  where event.is_test and (event.promoter_did is null or event.promoter_did=owner_id);

  insert into public.collectible_campaigns(event_id,promoter_did,title,quantity,active,image_url)
    values(collectible_event,owner_id,'Outsyd Cap',20,true,'/assets/outsyd-cap.webp')
    on conflict(event_id,title) do update
    set image_url=excluded.image_url,active=true
    where collectible_campaigns.promoter_did=excluded.promoter_did;

  if not found then raise exception 'The featured collectible belongs to another promoter.'; end if;
end
$$;
