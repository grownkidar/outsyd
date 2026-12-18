'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useAccount } from './account';
import { useMobileLayout } from './mobile-screen';

const steps = [
  {target:'discover',title:'Find your next event',description:'Open Discover to browse events in your city and filter by what you like.'},
  {target:'saved',title:'Save events for later',description:'Tap the bookmark on an event to find it again in Saved.'},
  {target:'tickets',title:'Find your tickets',description:'Open My tickets to see confirmed tickets and show your entry code at the event.'},
];

export function HomeTour() {
  const {api,accountId} = useAccount();
  const [pending,setPending] = useState(false);
  const [error,setError] = useState(false);
  useEffect(()=>{
    if (!accountId) return;
    const controller = new AbortController();
    api<{pending:boolean}>('/api/home-tour',{signal:controller.signal}).then(result=>{
      if (!controller.signal.aborted) setPending(result.pending);
    }).catch(()=>{});
    return ()=>controller.abort();
  },[api,accountId]);

  function finish() {
    setPending(false);
    api('/api/home-tour',{method:'PUT'}).catch(()=>setError(true));
  }

  if (pending) return <TourDialog finish={finish}/>;
  return error && <p className="visually-hidden" role="status">The tour preference couldn’t sync. It may appear again on your next visit.</p>;
}

function TourDialog({finish}:{finish:()=>void}) {
  const [index,setIndex] = useState(0);
  const mobile = useMobileLayout();
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const spotlight = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const step = steps[index];

  useLayoutEffect(()=>{
    const modal = dialog.current;
    modal?.showModal();
    return ()=>modal?.close();
  },[]);

  useLayoutEffect(()=>{
    const target = document.querySelector<HTMLElement>(`${mobile ? '.mobile-tabs' : '.desktop-rail'} [data-tour-item="${step.target}"]`);
    const panel = card.current;
    const ring = spotlight.current;
    if (!panel || !ring) return;

    function position() {
      if (!panel || !ring) return;
      const rect = target?.getBoundingClientRect();
      ring.hidden = !rect?.width;
      const maxLeft = Math.max(16,window.innerWidth-panel.offsetWidth-16);
      const maxTop = Math.max(16,window.innerHeight-panel.offsetHeight-16);
      const left = mobile || !rect ? 16 : Math.min(maxLeft,rect.right+16);
      const top = rect ? (mobile ? rect.top-panel.offsetHeight-16 : rect.top) : maxTop/2;
      panel.style.left = `${left}px`;
      panel.style.top = `${Math.max(16,Math.min(maxTop,top))}px`;
      if (rect) Object.assign(ring.style,{left:`${rect.left}px`,top:`${rect.top}px`,width:`${rect.width}px`,height:`${rect.height}px`});
    }

    position();
    title.current?.focus({preventScroll:true});
    const observer = new ResizeObserver(position);
    observer.observe(panel);
    if (target) observer.observe(target);
    window.addEventListener('resize',position);
    window.addEventListener('scroll',position,{passive:true});
    return ()=>{
      observer.disconnect();
      window.removeEventListener('resize',position);
      window.removeEventListener('scroll',position);
    };
  },[mobile,step]);

  return <dialog ref={dialog} className="home-tour-dialog" aria-labelledby="home-tour-title" aria-describedby="home-tour-description"
    onCancel={event=>{event.preventDefault();finish();}}>
    <div className="home-tour-spotlight" ref={spotlight} aria-hidden="true"/>
    <div className="profile-panel home-tour-card" ref={card}>
      <span className="home-tour-step">{index+1} of {steps.length}</span>
      <h2 id="home-tour-title" ref={title} tabIndex={-1}>{step.title}</h2>
      <p id="home-tour-description">{step.description}</p>
      <div className="home-tour-actions">
        <button type="button" className="plain" onClick={finish}>Skip tour</button>
        <div>
          {index>0 && <button type="button" className="plain" onClick={()=>setIndex(index-1)}>Back</button>}
          <button type="button" className="button primary" onClick={()=>index===steps.length-1 ? finish() : setIndex(index+1)}>
            {index===steps.length-1 ? 'Done' : 'Next'}
          </button>
        </div>
      </div>
    </div>
  </dialog>;
}
