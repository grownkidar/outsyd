'use client';

import { useEffect,useState } from 'react';
import Link from 'next/link';
import { useRouter,useSearchParams } from 'next/navigation';
import { ArrowLeft,Share2 } from 'lucide-react';
import { OutsydBrandIcon } from '../../outsyd-brand-icon';
import { VenueIcon } from '../../venue-icon';
import { ProBadge } from '../../pro-badge';
import { Avatar } from '../../avatar';
import { appHomePath } from '@/lib/browser-landing';
import { ticketTierAt } from '@/lib/ticket-sale';
import { eventDate,eventHref,eventLocationLabel,promoterProfileHref,ticketPrice,type CheckoutAvailability,type Event } from '@/lib/catalog';
import { useActivity } from '../../activity';
import { hasPrivy } from '../../account';
import { AuthEntry } from '../../auth-entry';
import Checkout,{ TicketOptions } from '../../checkout';
import { DesktopRail } from '../../desktop-rail';
import { SaveEvent } from '../../event-card';
import { EventCountdown } from '../../event-countdown';
import { useSavedEvents } from '../../saved-events';
import { EventRating } from './event-rating';

export function EventDetail({event,demo,salesOpen,pricingAt,availability,initialTier,initialQuantity,backHref}:{
  event:Event;demo:boolean;salesOpen:boolean;pricingAt:number;availability:CheckoutAvailability;initialTier?:string;initialQuantity:number;backHref:string;
}) {
  const [selected,setSelected] = useState(initialTier);
  const [now,setNow] = useState(pricingAt);
  const [authQuantity,setAuthQuantity] = useState<number|null>(null);
  const [shareStatus,setShareStatus] = useState('');
  const [shareLink,setShareLink] = useState('');
  const {savedIds,toggleSaved} = useSavedEvents();
  const {refresh} = useActivity();
  const router = useRouter();
  const search = useSearchParams().toString();
  const eventPageHref = eventHref(event.slug)+(search ? '?'+search : '');
  const fromTickets = backHref.startsWith('/tickets');
  const saleTiers = event.ticket_types.map(item=>ticketTierAt(item,now)).filter(item=>item!==null);
  const saleEvent = {...event,ticket_types:saleTiers};
  const tier = saleTiers.find(item=>item.id===selected) ?? saleTiers[0];
  const canBuy = salesOpen && Date.parse(event.starts_at)>now;
  const lowest = saleTiers.length ? Math.min(...saleTiers.map(item=>item.price_kobo)) : null;
  const price = event.sandbox ? 'Free' : lowest===null ? ''
    : (lowest>0 && saleTiers.length>1 ? 'From ' : '')+ticketPrice(lowest);
  const bookingEnabled = hasPrivy && (!demo || event.sandbox);

  useEffect(()=>{
    const transitions = [event.starts_at,...event.ticket_types.map(item=>item.sales_cutoff_at ?? '')].map(time=>Date.parse(time));
    let timer:number|undefined;
    function tick() {
      window.clearTimeout(timer);
      const current = Date.now();
      setNow(current);
      const next = Math.min(...transitions.filter(time=>time>current));
      if (Number.isFinite(next)) timer=window.setTimeout(tick,Math.min(next-current,2147483647));
    }
    tick();
    document.addEventListener('visibilitychange',tick);
    return ()=>{window.clearTimeout(timer);document.removeEventListener('visibilitychange',tick);};
  },[event.starts_at,event.ticket_types]);

  useEffect(()=>{
    if (!initialTier || !event.ticket_types.some((item)=>item.id === initialTier)) return;
    const frame = requestAnimationFrame(()=>document.getElementById('event-tickets')?.scrollIntoView({block:'start',behavior:'instant'}));
    return ()=>cancelAnimationFrame(frame);
  },[event.ticket_types,initialTier]);

  useEffect(()=>{
    if (!shareStatus) return;
    const timeout = window.setTimeout(()=>setShareStatus(''),3000);
    return ()=>window.clearTimeout(timeout);
  },[shareStatus]);

  function selectTier(id:string) {
    setSelected(id);
    const url = new URL(window.location.href);
    url.searchParams.set('tier',id);
    window.history.replaceState(null,'',url);
  }

  async function shareEvent() {
    setShareStatus('');
    setShareLink('');
    const url = new URL(eventHref(event.slug),window.location.origin).href;
    if (typeof navigator.share==='function') {
      try {await navigator.share({title:event.title,url});return;}
      catch (error) {if (error instanceof DOMException && error.name==='AbortError') return;}
    }
    try {await navigator.clipboard.writeText(url);setShareStatus('Event link copied.');}
    catch {setShareLink(url);}
  }

  const bookmark = <SaveEvent event={event} saved={Boolean(savedIds?.includes(event.id))} toggle={toggleSaved}/>;

  return <>
    <header className="event-top wrap">
      <Link href={backHref} className="event-back" aria-label={fromTickets ? 'Back to My tickets' : backHref === appHomePath ? 'Back to Home' : 'Back to Discover'}><ArrowLeft size={21} aria-hidden="true"/></Link>
      <span>About Event</span>
    </header>
    <div className="desktop-shell wrap">
      <DesktopRail current={fromTickets ? 'tickets' : backHref === appHomePath ? 'home' : 'discover'}/>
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
            <p className="event-subtitle">{event.category}{event.preview_only ? ' · Preview event' : event.is_test || event.sandbox ? ' · Test event' : ''}</p>
            <div className="event-summary-row">
              {event.promoter && <div className="event-promoter-details">
                <Link className="plain event-promoter" href={promoterProfileHref(event.promoter.slug,eventPageHref)}>
                  <Avatar image={event.promoter.avatar} size={33}/>
                  <span>{event.promoter.name}</span><ProBadge state={event.promoter.badge} compact context="event"/>
                </Link>
              </div>}
              <div className="event-share">
                <button type="button" className="button secondary event-share-trigger" onClick={()=>void shareEvent()}>
                  <Share2 size={17} aria-hidden="true"/> Share event
                </button>
                {shareStatus && <span className="event-share-feedback" role="status">{shareStatus}</span>}
                {shareLink && <div className="event-share-feedback">
                  <label className="field">Share event link<input readOnly value={shareLink} onFocus={event=>event.currentTarget.select()}/></label>
                  <button type="button" className="plain" onClick={()=>setShareLink('')}>Close</button>
                </div>}
              </div>
            </div>
            {event.countdown_enabled && <EventCountdown startsAt={event.starts_at} showLabel/>}
            <dl className="event-facts">
              <div><dt><OutsydBrandIcon name="event" size={17}/> Date and time</dt>
                <dd><time dateTime={event.starts_at}>{eventDate(event.starts_at,true)} WAT</time></dd></div>
              <div><dt><VenueIcon/> Venue</dt><dd>{eventLocationLabel(event.venue,event.city)}</dd></div>
            </dl>
            {event.description.trim() && <section className="event-description" aria-labelledby="event-description-heading">
              <div className="event-description-heading">
                <h2 id="event-description-heading">About this event</h2>
              </div>
              <p>{event.description}</p>
            </section>}
            {event.ratings_enabled && !event.promoter_free_listing && <EventRating event={event} interactive={!demo} returnTo={eventPageHref}/>}
          </article>
          <section className="event-tickets profile-panel stack" id="event-tickets" tabIndex={-1} aria-labelledby="event-tickets-heading">
            <h2 id="event-tickets-heading">Tickets</h2>
            {event.ticket_transfers_allowed===false && <p className="muted">Ticket transfers are disabled for this event.</p>}
            {tier && canBuy ? bookingEnabled
              ? <Checkout event={saleEvent} tier={tier} pricingAt={now} selectTier={selectTier} availability={availability} mobileSave={bookmark} backHref={backHref}
                initialQuantity={initialQuantity} requestSignIn={setAuthQuantity}
                showTickets={(id,confirmed=true)=>{
                  refresh();
                  router.push('/tickets?'+(confirmed ? 'ticket='+encodeURIComponent(id) : 'reference=outsyd-'+encodeURIComponent(id)));
                }}/>
              : <><TicketOptions event={saleEvent} tier={tier} pricingAt={now} selectTier={selectTier}/><p className="notice">Ticket sales are unavailable for this event.</p></>
              : <p className="notice">{event.preview_only ? 'Tickets are unavailable for this preview event.' : 'Ticket sales are closed.'}</p>}
          </section>
        </div>
      </main>
    </div>
    {(!tier || !canBuy || !bookingEnabled) && <div className="event-mobile-actions">{bookmark}</div>}
    {authQuantity && tier && <AuthEntry close={()=>setAuthQuantity(null)} returnTo={eventHref(event.slug,tier.id,authQuantity,backHref)}
      context={'Sign in or create an account to get tickets for '+event.title+'.'}/>}
  </>;
}
