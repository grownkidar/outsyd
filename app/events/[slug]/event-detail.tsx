'use client';

import { useEffect,useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft,CalendarDays,Star } from 'lucide-react';
import { VenueIcon } from '../../venue-icon';
import { ProBadge } from '../../pro-badge';
import { eventDate,eventHref,money,type CheckoutAvailability,type Event } from '@/lib/catalog';
import { useActivity } from '../../activity';
import { hasPrivy } from '../../account';
import { AuthEntry } from '../../auth-entry';
import Checkout,{ TicketOptions } from '../../checkout';
import { DesktopRail } from '../../desktop-rail';
import { SaveEvent } from '../../event-card';
import { useSavedEvents } from '../../saved-events';

export function EventDetail({event,demo,salesOpen,availability,initialTier,initialQuantity,backHref}:{
  event:Event;demo:boolean;salesOpen:boolean;availability:CheckoutAvailability;initialTier?:string;initialQuantity:number;backHref:string;
}) {
  const [selected,setSelected] = useState(initialTier);
  const [authQuantity,setAuthQuantity] = useState<number|null>(null);
  const {savedIds,toggleSaved} = useSavedEvents();
  const {refresh} = useActivity();
  const router = useRouter();
  const tier = event.ticket_types.find((item)=>item.id === selected) ?? event.ticket_types[0];
  const price = event.sandbox ? 'Free' : tier
    ? (event.ticket_types.length > 1 ? 'From ' : '')+money(Math.min(...event.ticket_types.map((item)=>item.price_kobo))) : '';
  const bookingEnabled = hasPrivy && (!demo || event.sandbox);

  useEffect(()=>{
    if (!initialTier || !event.ticket_types.some((item)=>item.id === initialTier)) return;
    const frame = requestAnimationFrame(()=>document.getElementById('event-tickets')?.scrollIntoView({block:'start',behavior:'instant'}));
    return ()=>cancelAnimationFrame(frame);
  },[event.ticket_types,initialTier]);

  function selectTier(id:string) {
    setSelected(id);
    const url = new URL(window.location.href);
    url.searchParams.set('tier',id);
    window.history.replaceState(null,'',url);
  }

  const bookmark = <SaveEvent event={event} saved={Boolean(savedIds?.includes(event.id))} toggle={toggleSaved}/>;

  return <>
    <header className="event-top wrap">
      <Link href={backHref} className="event-back" aria-label={backHref === '/' ? 'Back to Home' : 'Back to Discover'}><ArrowLeft size={21} aria-hidden="true"/></Link>
      <span>About Event</span>
    </header>
    <div className="desktop-shell wrap">
      <DesktopRail current={backHref === '/' ? 'home' : 'discover'}/>
      <main className="event-page">
        <div className="event-layout">
          <article className="event-information">
            <div className="event-cover-card">
              <img className="event-cover" src={event.image_url} alt="" fetchPriority="high"/>
              <div className="event-desktop-save">{bookmark}</div>
            </div>
            <div className="event-title-row">
              <h1>{event.title}</h1>
              {price && <span className="event-price">{price}</span>}
            </div>
            <p className="event-subtitle">{event.category}{event.is_test || event.sandbox ? ' · Test event' : ''}</p>
            {event.promoter && <div className="event-promoter-details">
              <Link className="plain event-promoter" href={'/p/'+event.promoter.slug}>{event.promoter.name}</Link>
              {!event.promoter_free_listing && <ProBadge state={event.promoter.badge}/>}
            </div>}
            <dl className="event-facts">
              <div><dt><CalendarDays size={17} aria-hidden="true"/> Date and time</dt>
                <dd><time dateTime={event.starts_at}>{eventDate(event.starts_at,true)} WAT</time></dd></div>
              <div><dt><VenueIcon/> Venue</dt><dd>{event.venue}, {event.city}</dd></div>
            </dl>
            {event.description.trim() && <section className="event-description" aria-labelledby="event-description-heading">
              <div className="event-description-heading">
                <h2 id="event-description-heading">About this event</h2>
                {!event.promoter_free_listing && <EventRating rating={event.rating}/>}
              </div>
              <p>{event.description}</p>
            </section>}
            {!event.description.trim() && !event.promoter_free_listing && <EventRating rating={event.rating}/>}
          </article>
          <section className="event-tickets profile-panel stack" id="event-tickets" tabIndex={-1} aria-labelledby="event-tickets-heading">
            <h2 id="event-tickets-heading">Tickets</h2>
            {tier && salesOpen ? bookingEnabled
              ? <Checkout event={event} tier={tier} selectTier={selectTier} availability={availability} mobileSave={bookmark} backHref={backHref}
                initialQuantity={initialQuantity} requestSignIn={setAuthQuantity}
                showTickets={(id)=>{refresh();router.push('/tickets?ticket='+encodeURIComponent(id));}}/>
              : <><TicketOptions event={event} tier={tier} selectTier={selectTier}/><p className="notice">Ticket sales are unavailable for this event.</p></>
              : <p className="notice">Ticket sales are closed.</p>}
          </section>
        </div>
      </main>
    </div>
    {(!tier || !salesOpen || !bookingEnabled) && <div className="event-mobile-actions">{bookmark}</div>}
    {authQuantity && tier && <AuthEntry close={()=>setAuthQuantity(null)} returnTo={eventHref(event.slug,tier.id,authQuantity,backHref)}
      context={'Sign in or create an account to get tickets for '+event.title+'.'}/>}
  </>;
}

function EventRating({rating}:{rating?:number|null}) {
  return <div className="event-rating" aria-label={rating == null ? 'No ratings yet' : `${rating} out of 5 stars`}>
    <span className="event-stars" aria-hidden="true">{Array.from({length:5},(_,index)=><Star key={index} size={14}
      fill={rating != null && rating>=index+1 ? 'currentColor' : 'none'}/>)}</span>
    <span aria-hidden="true">{rating == null ? 'No ratings yet' : rating.toFixed(1)}</span>
  </div>;
}
