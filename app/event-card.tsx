import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import { OutsydNavigationIcon } from './outsyd-navigation-icon';
import { VenueIcon } from './venue-icon';
import { useState } from 'react';
import { eventDate, eventHref, eventLocationLabel, ticketPrice, type Event } from '@/lib/catalog';
import { ticketTierAt } from '@/lib/ticket-sale';

export function SaveEvent({ event, saved, toggle }: { event: Event; saved: boolean; toggle: (id: string) => void }) {
  return <button type="button" className="save-event" aria-label={(saved ? 'Remove saved event ' : 'Save event ') + event.title}
    aria-pressed={saved} onClick={() => toggle(event.id)}>
    <OutsydNavigationIcon name="saved"/>
  </button>;
}

export function EventCard({event,saved,toggle,from,homeCard=false}: {
  event:Event; saved:boolean; toggle:(id:string)=>void; from?:string; homeCard?:boolean;
}) {
  const [prefetch,setPrefetch] = useState(false);
  const now = Date.now();
  const prices = event.ticket_types.flatMap(tier=>{
    const offer = ticketTierAt(tier,now);
    return offer ? [offer.price_kobo] : [];
  });
  const lowest = prices.length ? Math.min(...prices) : null;
  return <article className="card">
    <Link className="card-action" href={eventHref(event.slug,undefined,1,from)} prefetch={prefetch ? true : null}
      aria-label={'View event: '+event.title}
      onPointerEnter={()=>setPrefetch(true)} onFocus={()=>setPrefetch(true)}>
      <div className="card-img"><img src={event.image_url} alt="" loading="lazy"/>
        <span className="label">{event.preview_only ? 'Preview event' : event.is_test ? 'Test event' : event.category}</span>
      </div>
      <div className="card-content">
        <span className="item-date">{eventDate(event.starts_at)}</span>
        <h3>{event.title}</h3>
        <span className="place"><VenueIcon size={15}/>{eventLocationLabel(event.venue,event.city)}</span>
        {homeCard && <span className="card-city">{event.city}</span>}
        <div className="card-footer">
          <span>{event.sandbox ? 'Free test ticket' : lowest===null ? 'Ticket sales closed' : lowest===0 ? ticketPrice(lowest) : 'From '+ticketPrice(lowest)}</span>
          <span className="card-arrow"><ArrowUpRight size={18} aria-hidden="true"/></span>
        </div>
      </div>
    </Link>
    <SaveEvent event={event} saved={saved} toggle={toggle}/>
  </article>;
}
