import Link from 'next/link';
import { ArrowUpRight, Bookmark } from 'lucide-react';
import { VenueIcon } from './venue-icon';
import { useId,useState } from 'react';
import { eventDate, eventHref, eventLocationLabel, money, type Event } from '@/lib/catalog';
import { isVerifiedProBadge,ProBadge } from './pro-badge';

export function SaveEvent({ event, saved, toggle }: { event: Event; saved: boolean; toggle: (id: string) => void }) {
  return <button type="button" className="save-event" aria-label={(saved ? 'Remove saved event ' : 'Save event ') + event.title}
    aria-pressed={saved} onClick={() => toggle(event.id)}>
    <Bookmark size={20} fill={saved ? 'currentColor' : 'none'} aria-hidden="true"/>
  </button>;
}

export function EventCard({event,saved,toggle,from,homeCard=false}: {
  event:Event; saved:boolean; toggle:(id:string)=>void; from?:string; homeCard?:boolean;
}) {
  const [prefetch,setPrefetch] = useState(false);
  const badgeId = useId();
  const badge = event.promoter?.badge;
  const showBadge = !homeCard && !event.promoter_free_listing && isVerifiedProBadge(badge);
  return <article className="card">
    <Link className="card-action" href={eventHref(event.slug,undefined,1,from)} prefetch={prefetch ? true : null}
      aria-label={'View event: '+event.title} aria-describedby={showBadge ? badgeId : undefined}
      onPointerEnter={()=>setPrefetch(true)} onFocus={()=>setPrefetch(true)}>
      <div className="card-img"><img src={event.image_url} alt="" loading="lazy"/>
        <span className="label">{event.preview_only ? 'Preview event' : event.is_test ? 'Test event' : event.category}</span>
      </div>
      <div className="card-content">
        <span className="item-date">{eventDate(event.starts_at)}</span>
        <h3>{event.title}</h3>
        <span className="place"><VenueIcon size={15}/>{eventLocationLabel(event.venue,event.city)}</span>
        {homeCard && <span className="card-city">{event.city}</span>}
        {showBadge && <ProBadge state={badge} id={badgeId}/>}
        <div className="card-footer">
          <span>{event.sandbox ? 'Free test ticket' : event.ticket_types.length ? 'From ' + money(Math.min(...event.ticket_types.map((tier) => tier.price_kobo))) : 'Ticket sales closed'}</span>
          <span className="card-arrow"><ArrowUpRight size={18} aria-hidden="true"/></span>
        </div>
      </div>
    </Link>
    <SaveEvent event={event} saved={saved} toggle={toggle}/>
  </article>;
}
