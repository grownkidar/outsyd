alter table public.events
  add column collections text[] not null default '{}',
  add column is_test boolean not null default false,
  add constraint events_supported_collections check (
    collections <@ array['detty-december','top-picks','popular','rave','recommended','tech-junkie','workout']::text[]
  );

alter table public.profiles drop constraint profiles_avatar_check;
alter table public.profiles add constraint profiles_avatar_check check (
  avatar is null
  or (char_length(avatar) <= 120032 and avatar like 'data:image/webp;base64,%')
  or avatar ~ '^storage:[a-f0-9]{64}/[a-f0-9-]{36}\.webp$'
);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('outsyd-media','outsyd-media',true,5242880,array['image/jpeg','image/png','image/webp','image/svg+xml']),
  ('outsyd-avatars','outsyd-avatars',false,150000,array['image/webp'])
on conflict (id) do nothing;

-- Relist the dated draft copies as upcoming test events. The original dates and
-- amounts remain in outsyd_draft. Legacy price values are denominated in NGN.
do $$
begin
  if to_regclass('outsyd_draft.events') is not null then
    with scheduled as (
      select e.id, lower(trim(e.category)) as category,
        (date_trunc('day', now() at time zone 'Africa/Lagos') + interval '14 days 18 hours'
          + row_number() over (order by original.id) * interval '2 days') at time zone 'Africa/Lagos' as next_start
      from outsyd_draft.events original
      join public.events e on e.slug = 'draft-event-' || original.id
      where not e.published
    )
    update public.events e set
      starts_at = s.next_start, ends_at = s.next_start + interval '3 hours',
      venue = 'Outsyd test venue', published = true, is_test = true,
      category = case s.category when 'tech' then 'Tech' when 'sports' then 'Fitness'
        when 'rave' then 'Nightlife' when 'music' then 'Music' else 'Culture' end,
      description = concat_ws(E'\n\n',nullif(e.description,''),'This is a test listing for trying Outsyd.'),
      collections = case s.category
        when 'tech' then array['tech-junkie','recommended']
        when 'sports' then array['workout','recommended']
        when 'rave' then array['rave','popular']
        else array['top-picks','popular']
      end,
      image_url = case s.category
        when 'tech' then '/assets/tech.jpg'
        when 'sports' then '/assets/workout.jpg'
        when 'rave' then '/assets/nightlife.jpg'
        else '/assets/music.jpg'
      end
    from scheduled s where s.id = e.id;

    insert into public.ticket_types (event_id,name,price_kobo,capacity)
    select e.id,'Regular',round(original.price*100)::integer,50
    from outsyd_draft.events original
    join public.events e on e.slug = 'draft-event-' || original.id
    where e.is_test and original.price >= 50 and original.price <= 21474836.47
    on conflict (event_id,name) do nothing;
  end if;
end;
$$;
