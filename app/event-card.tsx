import Link from 'next/link';
import { ArrowUpRight, Bookmark, MapPin } from 'lucide-react';
import { useId,useState } from 'react';
import { eventDate, eventHref, money, type Event } from '@/lib/catalog';
import { ProBadge } from './pro-badge';

export function SaveEvent({ event, saved, toggle }: { event: Event; saved: boolean; toggle: (id: string) => void }) {
  return <button type="button" className="save-event" aria-label={(saved ? 'Remove saved event ' : 'Save event ') + event.title}
    aria-pressed={saved} onClick={() => toggle(event.id)}>
    <Bookmark size={20} fill={saved ? 'currentColor' : 'none'} aria-hidden="true"/>
  </button>;
}

const badgeDate = new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'Africa/Lagos'});

export function EventCard({event,saved,toggle,from,homeCard=false}: {
  event:Event; saved:boolean; toggle:(id:string)=>void; from?:string; homeCard?:boolean;
}) {
  const [prefetch,setPrefetch] = useState(false);
  const badgeId = useId();
  const badge = homeCard ? null : event.promoter?.badge;
  return <article className="card">
    <Link className="card-action" href={eventHref(event.slug,undefined,1,from)} prefetch={prefetch ? true : null}
      aria-label={'View event: '+event.title} aria-describedby={badge ? badgeId : undefined}
      onPointerEnter={()=>setPrefetch(true)} onFocus={()=>setPrefetch(true)}>
      <div className="card-img"><img src={event.image_url} alt="" loading="lazy"/>
        {homeCard && <time className="card-date-badge" dateTime={event.starts_at} aria-hidden="true">
          {badgeDate.formatToParts(new Date(event.starts_at)).filter(({type})=>type !== 'literal').map(({type,value})=><span key={type}>{value}</span>)}
        </time>}
        <span className="label">{event.is_test ? 'Test event' : event.category}</span>
      </div>
      <div className="card-content">
        <span className="item-date">{eventDate(event.starts_at)}</span>
        <h3>{event.title}</h3>
        <span className="place"><MapPin size={15} aria-hidden="true"/>{event.venue}, {event.city}</span>
        {homeCard && <span className="card-city">{event.city}</span>}
        <ProBadge state={badge} id={badgeId}/>
        <div className="card-footer">
          <span>{event.sandbox ? 'Free test ticket' : event.ticket_types.length ? 'From ' + money(Math.min(...event.ticket_types.map((tier) => tier.price_kobo))) : 'Ticket sales closed'}</span>
          <span className="card-arrow"><ArrowUpRight size={18} aria-hidden="true"/></span>
        </div>
      </div>
    </Link>
    <SaveEvent event={event} saved={saved} toggle={toggle}/>
  </article>;
}
