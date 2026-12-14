'use client';

import { Star } from 'lucide-react';
import { useEffect,useRef,useState } from 'react';
import type { Event } from '@/lib/catalog';
import { hasPrivy,useAccount } from '../../account';
import { AuthEntry } from '../../auth-entry';

type RatingResult = {ownRating:number;communityRating:number;ratingCount:number};
const ratings = [1,2,3,4,5];

export function EventRating({event,interactive,returnTo}:{event:Event;interactive:boolean;returnTo:string}) {
  const {accountId} = useAccount();
  return <RatingPanel key={event.id+':'+(accountId ?? 'guest')} event={event} interactive={interactive} returnTo={returnTo}/>;
}

function RatingPanel({event,interactive,returnTo}:{event:Event;interactive:boolean;returnTo:string}) {
  const {accountId,api} = useAccount();
  const [ownRating,setOwnRating] = useState<number|null>(null);
  const [result,setResult] = useState<RatingResult>();
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [signIn,setSignIn] = useState(false);
  const lookup = useRef<AbortController|null>(null);

  useEffect(()=>{
    if (!interactive || !accountId) return;
    const controller = new AbortController();
    const {signal} = controller;
    lookup.current = controller;
    api<{ownRating:number|null}>('/api/event-ratings?event='+encodeURIComponent(event.id),{signal})
      .then(({ownRating})=>{if (!signal.aborted) setOwnRating(ownRating);}).catch(()=>{});
    return ()=>controller.abort();
  },[accountId,api,event.id,interactive]);

  async function rate(stars:number) {
    lookup.current?.abort();
    setBusy(true);setError('');
    try {
      const saved = await api<RatingResult>('/api/event-ratings',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({eventId:event.id,stars})});
      setResult(saved);
      setOwnRating(saved.ownRating);
    } catch (cause) {setError(cause instanceof Error ? cause.message : 'Could not save your rating.');}
    finally {setBusy(false);}
  }

  const average = result?.communityRating ?? event.communityRating;
  const count = result?.ratingCount ?? event.ratingCount ?? 0;
  return <section className="event-rating-panel stack" aria-labelledby="event-rating-heading">
    <h2 id="event-rating-heading">Event ratings</h2>
    <div className="event-rating">
      <Star size={17} fill={average!=null ? 'currentColor' : 'none'} aria-hidden="true"/>
      <span>{average==null ? 'No community ratings yet' : `${average.toFixed(1)} out of 5 · ${count} ${count===1 ? 'rating' : 'ratings'}`}</span>
    </div>
    {event.rating!=null && <p className="muted">Promoter rating {event.rating.toFixed(1)} out of 5</p>}
    {interactive && hasPrivy && (accountId ? <>
      <div className="event-rate-controls" role="group" aria-label="Your rating">
        {ratings.map(stars=><button type="button" className="event-rate-star" key={stars} aria-pressed={ownRating===stars}
          aria-label={stars===1 ? 'Rate 1 star' : `Rate ${stars} stars`} disabled={busy} onClick={()=>void rate(stars)}>
          <Star size={22} fill={ownRating!=null && stars<=ownRating ? 'currentColor' : 'none'} aria-hidden="true"/>
        </button>)}
      </div>
      {ownRating!=null && <p className="muted" role="status">Your rating {ownRating} out of 5</p>}
      {error && <p className="danger" role="alert">{error}</p>}
    </> : <button type="button" className="plain auth-link" onClick={()=>setSignIn(true)}>Sign in to rate</button>)}
    {signIn && <AuthEntry close={()=>setSignIn(false)} returnTo={returnTo} context="Sign in to rate this event."/>}
  </section>;
}
