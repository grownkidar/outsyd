'use client';

import { useEffect,useState } from 'react';
import Link from 'next/link';
import { eventDate,eventHref,type Event } from '@/lib/catalog';
import { cityFeaturedEvents,featureProblems,locationKey } from '@/lib/event-discovery';
import { useAccount } from '../../account';

type Catalogue = {events:Event[];allowTest:boolean;test:boolean;localPreview:boolean};

export function FeaturedEvents() {
  const {accountId} = useAccount();
  return <AccountFeaturedEvents key={accountId}/>;
}

function AccountFeaturedEvents() {
  const {api} = useAccount();
  const [catalogue,setCatalogue] = useState<Catalogue>();
  const [city,setCity] = useState('');
  const [error,setError] = useState('');
  const [saving,setSaving] = useState(false);
  const [revision,reload] = useState(0);
  useEffect(()=>{
    const controller = new AbortController();
    api<Catalogue>('/api/featured-events',{signal:controller.signal})
      .then(result=>{if (!controller.signal.aborted) setCatalogue(result);})
      .catch(cause=>{if (!controller.signal.aborted) setError(cause.message);});
    return ()=>controller.abort();
  },[api,revision]);

  async function feature(id:string,featured:boolean) {
    setSaving(true);setError('');
    try {
      await api('/api/featured-events',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({id,featured})});
      reload(value=>value+1);
    } catch (cause) {setError(cause instanceof Error ? cause.message : 'Could not save featured placement.');}
    finally {setSaving(false);}
  }

  if (!catalogue) return <p role={error ? 'alert' : 'status'}>{error || 'Loading events…'}</p>;
  const cities = [...new Map(catalogue.events.map(event=>[locationKey(event.city),event.city])).values()].sort();
  const selectedCity = cities.includes(city) ? city : cities[0] ?? '';
  const selected = cityFeaturedEvents(catalogue.events,selectedCity,catalogue.allowTest);
  const visible = catalogue.events.filter(event=>locationKey(event.city)===locationKey(selectedCity));

  return <section className="profile-panel pro-panel stack">
    <label className="field">City<select value={selectedCity} onChange={event=>setCity(event.target.value)}>
      {cities.map(name=><option key={name}>{name}</option>)}
    </select></label>
    <h2>Home carousel</h2>
    {selected.length ? <ol>{selected.map(event=><li key={event.id}><Link href={eventHref(event.slug)}>{event.title}</Link></li>)}</ol>
      : <p>No featured events qualify in this city.</p>}
    <p className="muted">Outsyd picks rank first. Within each group, verified ticket buyer ratings help rank events and carry more weight as more buyers vote. Event date breaks ties.</p>
    {error && <p role="alert" className="danger">{error}</p>}
    <h2>Upcoming listings</h2>
    {visible.map(event=>{
      const problems = featureProblems(event,catalogue.allowTest);
      const editorial = event.featurePriority===2;
      return <article key={event.id} className="pro-event-row">
        <img src={event.image_url} alt="" width={80} height={64}/>
        <div><h3><Link href={eventHref(event.slug)}>{event.title}</Link></h3>
          <p className="muted">{eventDate(event.starts_at)} · {editorial ? 'Outsyd pick' : event.featurePriority===1 ? 'Premium submission' : 'No placement requested'}</p>
          {event.communityRating!=null && <p className="muted">Ticket buyer rating {event.communityRating.toFixed(1)} out of 5 · {event.ratingCount} {event.ratingCount===1 ? 'vote' : 'votes'}</p>}
          {problems.length>0 && <p className="muted">{problems.join(' · ')}</p>}
        </div>
        <button type="button" className="button secondary" disabled={saving || (!catalogue.localPreview && Boolean(event.is_test)!==catalogue.test) || (!editorial && problems.length>0)}
          onClick={()=>void feature(event.id,!editorial)}>{editorial ? 'Remove Outsyd pick' : 'Feature event'}</button>
      </article>;
    })}
  </section>;
}
