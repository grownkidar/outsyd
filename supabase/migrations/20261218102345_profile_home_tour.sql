-- Offer the first-use tour to profiles created after this migration.
alter table public.profiles
  add column home_tour_eligible boolean not null default false,
  add column home_tour_test_seen boolean not null default false,
  add column home_tour_live_seen boolean not null default false;

alter table public.profiles alter column home_tour_eligible set default true;
