alter table public.collectible_campaigns add column image_url text;

update public.collectible_campaigns
set image_url = case lower(btrim(title))
  when 'outsyd tee' then '/assets/outsyd-tee.webp'
  when 'outsyd cap' then '/assets/outsyd-cap.webp'
end
where lower(btrim(title)) in ('outsyd tee','outsyd cap');
