create table public.event_ticket_venues (
  event_id uuid primary key references public.events(id) on delete cascade,
  venue text not null check (char_length(trim(venue)) between 2 and 300 and venue !~ '[[:cntrl:]]')
);

alter table public.event_ticket_venues enable row level security;
revoke all on public.event_ticket_venues from public, anon, authenticated;
grant select,insert,update,delete on public.event_ticket_venues to service_role;

create function public.outsyd_set_ticket_venue(p_did text,p_domain text,p_event uuid,p_venue text)
returns void language plpgsql security invoker set search_path='' as $$
declare
  event_row public.events;
begin
  if p_domain is null or p_domain not in ('test','live')
    or public.outsyd_promoter_plan(p_did,p_domain) is distinct from 'premium' then
    raise exception 'This feature requires Outsyd Pro Premium.';
  end if;

  select * into event_row from public.events where id=p_event and promoter_did=p_did
    and is_test=(p_domain='test') for update;
  if not found then raise exception 'Event not found in your workspace.'; end if;
  if lower(trim(event_row.venue))<>'undisclosed' and lower(trim(event_row.city))<>'undisclosed' then
    raise exception 'Set the public venue to Undisclosed before adding a ticket-only venue.';
  end if;

  if p_venue is null then
    delete from public.event_ticket_venues where event_id=p_event;
  else
    insert into public.event_ticket_venues (event_id,venue) values (p_event,trim(p_venue))
    on conflict (event_id) do update set venue=excluded.venue;
  end if;
end
$$;

create function public.outsyd_member_ticket_venues(p_did text,p_tickets uuid[],p_wallets text[])
returns table(ticket_id uuid,venue text)
language sql stable security invoker set search_path='' as $$
  select ticket.id,location.venue
  from public.tickets ticket
  join public.orders payment on payment.id=ticket.order_id
  join public.ticket_types tier on tier.id=payment.ticket_type_id
  join public.events event on event.id=tier.event_id
  join public.event_ticket_venues location on location.event_id=event.id
  where ticket.id=any(p_tickets) and payment.status='paid' and payment.method in ('card','bank_transfer','eth')
    and (lower(trim(event.venue))='undisclosed' or lower(trim(event.city))='undisclosed')
    and (ticket.owner_did=p_did or (ticket.owner_did is null and ticket.owner_wallet=any(p_wallets)))
$$;

revoke execute on function public.outsyd_set_ticket_venue(text,text,uuid,text),
  public.outsyd_member_ticket_venues(text,uuid[],text[]) from public, anon, authenticated;
grant execute on function public.outsyd_set_ticket_venue(text,text,uuid,text),
  public.outsyd_member_ticket_venues(text,uuid[],text[]) to service_role;
