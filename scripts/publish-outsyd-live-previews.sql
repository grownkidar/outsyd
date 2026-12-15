-- Publish sample listings separately from their test originals and tickets.
do $$
declare
  owner_id text;
  published_count integer;
begin
  perform pg_advisory_xact_lock(hashtextextended('outsyd-live-previews',0));

  select privy_did into strict owner_id from public.promoter_profiles
  where lower(trim(name))='outsyd' and is_public;

  if public.outsyd_promoter_plan(owner_id,'live') is distinct from 'premium' then
    raise exception 'The public Outsyd account must have Premium access in the live workspace.';
  end if;

  with selections(city,slug) as (values
    ('Abuja','abuja-december-social'),
    ('Abuja','the-clay-table'),
    ('Abuja','capital-after-hours'),
    ('Abuja','abuja-product-lab'),
    ('Abuja','abuja-mobility-morning'),
    ('Lagos','gallery-walk-at-dusk'),
    ('Lagos','island-december-sessions'),
    ('Lagos','mainland-live-room'),
    ('Lagos','lagos-builders-breakfast'),
    ('Lagos','lagos-sunrise-run-club'),
    ('Port Harcourt','ph-december-afterglow'),
    ('Port Harcourt','riverside-makers-market'),
    ('Port Harcourt','harbour-sound-system'),
    ('Port Harcourt','port-harcourt-dev-room'),
    ('Port Harcourt','ph-saturday-recovery'),
    ('Uyo','uyo-festive-courtyard'),
    ('Uyo','street-portrait-club'),
    ('Uyo','uyo-bass-room'),
    ('Uyo','uyo-design-systems-club'),
    ('Uyo','uyo-park-circuit')
  )
  insert into public.events as preview (
    slug,title,description,starts_at,ends_at,venue,city,category,image_url,collections,
    promoter_did,published,published_at,is_test,preview_only,ratings_enabled,countdown_enabled
  )
  select 'preview-' || event.slug,event.title,
    regexp_replace(event.description,'\s*This is an Outsyd test listing\.\s*$','','i') || ' This is a preview event. Tickets are unavailable.',
    event.starts_at,event.ends_at,'Outsyd preview venue',event.city,event.category,event.image_url,event.collections,
    owner_id,true,now(),false,true,false,event.countdown_enabled
  from selections join public.events event using (city,slug)
  where event.is_test and event.published and event.promoter_did=owner_id
  on conflict (slug) do update set published=true, published_at=coalesce(preview.published_at,excluded.published_at)
  where preview.preview_only and not preview.is_test and preview.promoter_did=owner_id;

  get diagnostics published_count = row_count;
  if published_count<>20 then
    raise exception 'Expected 20 Outsyd preview events. Check the source listings and preview slugs.';
  end if;
end
$$;
