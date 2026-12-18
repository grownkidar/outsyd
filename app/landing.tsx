'use client';

import Link from 'next/link';
import { useCallback,useEffect,useState } from 'react';
import { ArrowUpRight, ChevronLeft, ChevronRight } from 'lucide-react';
import { appHomePath } from '@/lib/browser-landing';
import { VenueIcon } from './venue-icon';
import { eventDate,eventHref,type Event } from '@/lib/catalog';
import { SaveEvent } from './event-card';

type Props = {
  events:Event[]; signedIn:boolean; visible:boolean; savedIds:string[] | null;
  toggleSaved:(id:string)=>void; browse:()=>void;
};
const featuredSlideDuration = 7000;

export function DesktopLanding({events,signedIn,visible,savedIds,toggleSaved,browse}:Props) {
  const [slide,setSlide] = useState<{index:number;previous?:number;direction?:'next'|'previous'}>({index:0});
  const [manual,setManual] = useState(false);
  const [hovered,setHovered] = useState(false);
  const [canRotate,setCanRotate] = useState(false);
  const total = events.length;
  const index = slide.index % Math.max(total,1);
  const rotating = visible && canRotate && !manual && !hovered && total>1;

  const advance = useCallback((step:1|-1)=>{
    setSlide(current=>{
      const previous = current.index % total;
      return {index:(previous+step+total)%total,previous,direction:step===1 ? 'next' : 'previous'};
    });
  },[total]);

  useEffect(()=>{
    if (total<2) return;
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const check = ()=>setCanRotate(!motion.matches && document.visibilityState==='visible');
    check();
    motion.addEventListener('change',check);
    document.addEventListener('visibilitychange',check);
    return ()=>{
      motion.removeEventListener('change',check);
      document.removeEventListener('visibilitychange',check);
    };
  },[total]);

  useEffect(()=>{
    if (!rotating) return;
    const timer = window.setTimeout(()=>advance(1),featuredSlideDuration);
    return ()=>window.clearTimeout(timer);
  },[advance,index,rotating]);

  function choose(step:1|-1) {
    setManual(true);
    advance(step);
  }

  return <div className="desktop-landing" data-signed-in={signedIn}>
    {total>0 && <section className="featured-events" aria-labelledby="featured-heading" aria-roledescription="carousel"
      onFocusCapture={()=>setManual(true)}
      onPointerEnter={event=>{if (event.pointerType==='mouse') setHovered(true);}}
      onPointerLeave={event=>{if (event.pointerType==='mouse') setHovered(false);}}>
      <div className="featured-heading">
        <h2 id="featured-heading">Featured Events</h2>
        <button type="button" className="plain" onClick={browse}>See all</button>
      </div>
      <div className="featured-slide">
        <div className="featured-frame" data-direction={slide.direction} aria-live={rotating ? 'off' : 'polite'}>
          {events.map((event,position)=>{
            const active = position===index;
            const outgoing = !active && position===slide.previous;
            return <div className="featured-panel" key={event.id} data-active={active} data-outgoing={outgoing}
              inert={!active} aria-hidden={active ? undefined : true}
              role="group" aria-roledescription="slide" aria-label={`${position+1} of ${total}`}>
              <Link className="landing-feature" href={eventHref(event.slug,undefined,1,appHomePath)} prefetch={active} aria-label={'View event: '+event.title}>
                <img src={event.image_url} alt="" fetchPriority={active ? 'high' : 'low'}/>
                {event.is_test && <span className="landing-feature-label">Test event</span>}
                <span className="landing-feature-content">
                  <span className="landing-feature-details">
                    <span className="landing-feature-date">{eventDate(event.starts_at)}</span>
                    <strong>{event.title}</strong>
                    <span className="place"><VenueIcon size={15}/>{event.venue}, {event.city}</span>
                  </span>
                  <span className="landing-feature-arrow"><ArrowUpRight size={20} aria-hidden="true"/></span>
                </span>
              </Link>
              <div className="featured-save"><SaveEvent event={event} saved={Boolean(savedIds?.includes(event.id))} toggle={toggleSaved}/></div>
            </div>;
          })}
        </div>
        {total > 1 && <div className="featured-controls">
          <button type="button" className="featured-control" aria-label="Previous featured event" onClick={()=>choose(-1)}><ChevronLeft size={15} aria-hidden="true"/></button>
          <button type="button" className="featured-control" aria-label="Next featured event" onClick={()=>choose(1)}><ChevronRight size={15} aria-hidden="true"/></button>
        </div>}
      </div>
    </section>}
  </div>;
}
