alter table public.events add column preview_only boolean not null default false;

create function public.outsyd_block_preview_orders()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
  if exists (
    select from public.ticket_types tier join public.events event on event.id=tier.event_id
    where tier.id=new.ticket_type_id and event.preview_only
  ) then
    raise exception 'Tickets are unavailable for preview events.';
  end if;
  return new;
end
$$;

revoke execute on function public.outsyd_block_preview_orders() from public, anon, authenticated;

create trigger outsyd_block_preview_orders
before insert or update of ticket_type_id on public.orders
for each row execute function public.outsyd_block_preview_orders();
