'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ArrowUpRight, ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react';
import { appHomePath } from '@/lib/browser-landing';
import { VenueIcon } from './venue-icon';
import { eventDate,eventHref,type Event } from '@/lib/catalog';
import { SaveEvent } from './event-card';

type Props = {
  events:Event[]; signedIn:boolean; savedIds:string[] | null;
  toggleSaved:(id:string)=>void; browse:()=>void;
};
export function DesktopLanding({events,signedIn,savedIds,toggleSaved,browse}:Props) {
  const [index,setIndex] = useState(0);
  const [paused,setPaused] = useState(false);
  const [hovered,setHovered] = useState(false);
  const total = events.length;
  const event = events[index % Math.max(total,1)];
  const canRotate = total > 1;
  useEffect(()=>{
    if (!canRotate || paused || hovered || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const timer = window.setInterval(()=>{
      if (!document.hidden) setIndex((value)=>(value+1)%total);
    },7000);
    return ()=>window.clearInterval(timer);
  },[canRotate,paused,hovered,total]);

  function advance(direction:number) {
    setPaused(true);
    setIndex((value)=>(value+direction+total)%total);
  }

  return <div className="desktop-landing" data-signed-in={signedIn}>
    {event && <section className="featured-events" aria-labelledby="featured-heading" aria-roledescription="carousel"
      onFocusCapture={(e)=>{ if (!e.target.closest('.rotation-control')) setPaused(true); }}
      onPointerEnter={(e)=>{ if (e.pointerType === 'mouse') setHovered(true); }}
      onPointerLeave={()=>setHovered(false)}>
      <div className="featured-heading">
        <h2 id="featured-heading">Featured Events</h2>
        <button type="button" className="plain" onClick={browse}>See all</button>
      </div>
      <div className="featured-slide" aria-live={paused ? 'polite' : 'off'} role="group" aria-roledescription="slide"
        aria-label={`${index % total+1} of ${total}`}>
        <Link className="landing-feature" href={eventHref(event.slug,undefined,1,appHomePath)} prefetch={true} aria-label={'View event: '+event.title}>
          <img src={event.image_url} alt="" fetchPriority="high"/>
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
      </div>
      {canRotate && <div className="featured-controls">
        <button type="button" className="featured-control rotation-control" aria-label={paused ? 'Play featured events' : 'Pause featured events'}
          onClick={()=>setPaused((value)=>!value)}>{paused ? <Play size={16}/> : <Pause size={16}/>}</button>
        <span className="featured-position" aria-hidden="true">{index%total+1} / {total}</span>
        <div className="featured-dots" aria-label="Choose a featured event">
          {events.map((item,position)=><button type="button" key={item.id} aria-label={'Show '+item.title}
            aria-current={index%total === position ? 'true' : undefined} onClick={()=>{setPaused(true);setIndex(position);}}/>) }
        </div>
        <div className="featured-arrows">
          <button type="button" className="featured-control" aria-label="Previous featured event" onClick={()=>advance(-1)}><ChevronLeft size={19}/></button>
          <button type="button" className="featured-control" aria-label="Next featured event" onClick={()=>advance(1)}><ChevronRight size={19}/></button>
        </div>
      </div>}
    </section>}
  </div>;
}
