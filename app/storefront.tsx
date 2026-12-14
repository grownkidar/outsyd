'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useLayoutEffect, useState, type FormEvent, type MouseEvent } from 'react';
import { ChevronDown, ChevronRight, MapPin, Search } from 'lucide-react';
import { collections,discoverHref,type DiscoverFilters,type Event } from '@/lib/catalog';
import { AuthEntry,accessContext } from './auth-entry';
import { useAccount } from './account';
import { Avatar } from './avatar';
import { EventCard } from './event-card';
import { DesktopLanding } from './landing';
import { DesktopRail } from './desktop-rail';
import { MobileNavigation } from './mobile-navigation';
import { NotificationBell } from './notification-bell';
import { useSavedEvents } from './saved-events';
import { EventCardSkeletons,HomeCatalogSkeleton } from './page-skeleton';

const ALL = 'All events';
const cityKey = (value:string) => value.trim().toLowerCase();

export function Storefront({events,demo,sandbox,unavailable,promptForProfile,loading=false}: {
  events:Event[]; demo:boolean; sandbox:boolean; unavailable:boolean;
  promptForProfile:boolean; loading?:boolean;
}) {
  const [accountPrompt,setAccountPrompt] = useState<'sign-in'|'sign-up'|'promoters'|'profile'|'discover'|null>(promptForProfile ? 'profile' : null);
  const [homeSearch,setHomeSearch] = useState('');
  const [chosenCity,setChosenCity] = useState('');
  const params = useSearchParams();
  const tab = params.get('tab') === 'discover' ? 'discover' : 'home';
  const category = params.get('category') || ALL;
  const city = params.get('city') ?? '';
  const query = params.get('q') ?? '';
  const collection = collections.find(([key])=>key === params.get('collection'))?.[0];
  const {signedIn,profile} = useAccount();
  const {savedIds,toggleSaved} = useSavedEvents();
  const isHome = tab === 'home';

  useLayoutEffect(()=>{
    if (!isHome) return;
    const reset = ()=>window.scrollTo({top:0,left:0,behavior:'instant'});
    reset();
    const frame = requestAnimationFrame(reset);
    return ()=>cancelAnimationFrame(frame);
  },[isHome]);

  const cities = [...new Set(events.map((item)=>item.city.trim().replace(/^./,(letter)=>letter.toUpperCase())))].sort();
  const profileCity = profile?.city.trim() || '';
  const homeCity = chosenCity || cities.find((item)=>cityKey(item) === cityKey(profileCity))
    || profileCity || (cities.includes('Lagos') ? 'Lagos' : cities[0]) || 'Lagos';
  const cityOptions = cities.includes(homeCity) ? cities : [homeCity,...cities];
  const categories = [ALL,...new Set(events.map((item)=>item.category))];
  const interested = (item:Event) => Number(profile?.interests.includes(item.category) === true);
  const localEvents = events.filter((item)=>cityKey(item.city) === cityKey(homeCity));
  const featured = [...localEvents].sort((a,b)=>Number(b.featured)-Number(a.featured)).slice(0,3);
  const recommended = [...localEvents].sort((a,b)=>interested(b)-interested(a));
  const regional = [...events].sort((a,b)=>Number(cityKey(b.city) === cityKey(homeCity))-Number(cityKey(a.city) === cityKey(homeCity)));
  const results = events.filter((item)=>
    (category === ALL || item.category === category) && (!city || cityKey(city) === cityKey(item.city))
    && (!collection || item.collections?.includes(collection))
    && [item.title,item.venue,item.city,item.category].some((value)=>value.toLowerCase().includes(query.trim().toLowerCase())));
  const collectionTitle = collections.find(([key])=>key === collection)?.[1];
  const firstName = profile?.fullName.trim().split(/\s+/)[0];
  const activeFilters = {city,category:category === ALL ? undefined : category,collection,q:query};
  const popular = regional.filter((item)=>item.collections?.includes('popular'));
  const popularEvents = popular.length ? popular : regional;

  function browse(page:'home'|'discover',filters:DiscoverFilters = {}) {
    const next = page === 'home' ? '/' : discoverHref(filters);
    if (window.location.pathname+window.location.search !== next) window.history.pushState(null,'',next);
    window.scrollTo({top:0,left:0,behavior:'instant'});
  }

  function openHome(event:MouseEvent<HTMLAnchorElement>) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    browse('home');
  }

  function updateFilters(changes:DiscoverFilters) {
    window.history.replaceState(null,'',discoverHref({...activeFilters,...changes}));
  }

  function search(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    browse('discover',{q:homeSearch});
  }

  const card = (item:Event)=><EventCard key={item.id} event={item} toggle={toggleSaved} homeCard={isHome}
    from={isHome ? '/' : discoverHref(activeFilters)} saved={Boolean(savedIds?.includes(item.id))}/>;

  return <>
    <a className="skip" href="#main-content">Skip to content</a>
    {isHome && <header className="desktop-top storefront-header" data-signed-in={signedIn}><div className="storefront-header-inner">
      <Link href="/" className="storefront-wordmark" aria-label="Outsyd home" onClick={openHome}>
        <img src="/assets/outsyd-mark-dark.svg" alt="" width="142" height="36"/>
      </Link>
      <form className="storefront-search" role="search" onSubmit={search}>
        <button aria-label="Search events"><Search size={19} aria-hidden="true"/></button>
        <input type="search" value={homeSearch} maxLength={100} onChange={(event)=>setHomeSearch(event.target.value)} placeholder="Search events" aria-label="Search events"/>
      </form>
      {signedIn ? <div className="storefront-tools" aria-label="Location and notifications">
        <CityPicker city={homeCity} options={cityOptions} change={setChosenCity} iconOnly/>
        <NotificationBell/>
      </div> : <>
        <nav className="storefront-links" aria-label="Browse Outsyd">
          <button type="button" aria-haspopup="dialog" onClick={()=>setAccountPrompt('discover')}>Discover Events</button>
          <Link href="/promoters" onClick={(event)=>{
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            event.preventDefault();setAccountPrompt('promoters');
          }}>For Promoters</Link>
          <Link href="/contact-support">Contact Support</Link>
          <Link href="/docs">Docs</Link>
        </nav>
        <div className="storefront-auth">
          <button type="button" onClick={()=>setAccountPrompt('sign-in')}>Log in</button>
          <button type="button" onClick={()=>setAccountPrompt('sign-up')}>Sign Up</button>
        </div>
      </>}
    </div></header>}
    {isHome && <header className="mobile-top">
      <div className="wrap mobile-top-inner">
        {signedIn ? <>
          <div className="mobile-welcome">
            <Link href="/profile" aria-label="Open your profile"><Avatar profile={profile} size={44}/></Link>
            <strong>{firstName ? 'Hello, '+firstName+'!' : 'Welcome to Outsyd'}</strong>
          </div>
          <div className="mobile-home-tools">
            <CityPicker city={homeCity} options={cityOptions} change={setChosenCity}/>
            <NotificationBell mobile/>
          </div>
        </> : <button type="button" className="mobile-home-mark" aria-label="Outsyd home" onClick={()=>browse('home')}>
          <img src="/assets/outsyd-mark.svg" alt="" width="156" height="36"/>
        </button>}
      </div>
    </header>}

    <div className="desktop-shell wrap storefront-shell" data-view={tab} data-signed-in={signedIn}>
      {(!isHome || signedIn) && <DesktopRail current={tab} browse={browse}/>}
      <main id="main-content" data-mobile-page={tab} tabIndex={-1} aria-busy={loading}>
        {unavailable && <p className="empty" role="status">Events are temporarily unavailable.</p>}
        {isHome && loading ? <HomeCatalogSkeleton signedIn={signedIn}/> : isHome ? <>
          <h1 className="visually-hidden">{signedIn ? 'Outsyd events' : 'Go Outsyd, Have Fun'}</h1>
          {categories.length > 1 && <div className="chips mobile-home-chips" aria-label="Browse categories" role="group">
            {categories.map((item)=><button type="button" className={item === ALL ? 'chip selected' : 'chip'} key={item}
              onClick={()=>browse('discover',{category:item})}>{item === ALL ? 'All' : item}</button>)}
          </div>}
          <DesktopLanding key={homeCity} events={featured} signedIn={signedIn} savedIds={savedIds} toggleSaved={toggleSaved}
            browse={()=>browse('discover',{city:homeCity})}/>
          <div className="home-catalog">
            {popularEvents.length > 0 && <section className="event-shelf desktop-popular" aria-labelledby="popular-events-heading">
              <div className="shelf-heading"><h2 id="popular-events-heading">Popular Events</h2>
                <button type="button" className="plain" onClick={()=>browse('discover',{collection:popular.length ? 'popular' : undefined})}>See all <ChevronRight size={17} aria-hidden="true"/></button>
              </div>
              <div className="shelf-items">{popularEvents.slice(0,5).map(card)}</div>
            </section>}
            <section className="event-shelf" aria-labelledby="city-events-heading">
              <div className="shelf-heading">
                <h2 id="city-events-heading">Events for you</h2>
                {recommended.length > 0 && <button type="button" className="plain" onClick={()=>browse('discover',{city:homeCity})}>See all</button>}
              </div>
              {recommended.length ? <div className="shelf-items">{recommended.slice(0,6).map(card)}</div>
                : !unavailable && <p className="empty">No upcoming events in {homeCity}.</p>}
            </section>
            {collections.map(([key,label])=>{
              const items = regional.filter((item)=>item.collections?.includes(key));
              if (!items.length) return null;
              return <section className="event-shelf" data-home-collection={key} key={key} aria-labelledby={'shelf-'+key}>
                <div className="shelf-heading"><h2 id={'shelf-'+key}>{label}</h2>
                  <button type="button" className="plain" onClick={()=>browse('discover',{collection:key})}>See all</button></div>
                <div className="shelf-items">{items.slice(0,6).map(card)}</div>
              </section>;
            })}
          </div>
        </> : <section id="discover" className="discover" aria-labelledby="events-heading">
          <div className="discover-heading">
            <div><h1 id="events-heading">{collectionTitle ?? 'Discover'}</h1>
              {collectionTitle && <button type="button" className="plain" onClick={()=>updateFilters({collection:undefined})}>All collections</button>}</div>
            <div className="discover-search-row">
              <label className="search"><Search size={19} aria-hidden="true"/>
                <input type="search" placeholder="Search events" aria-label="Search events" value={query} maxLength={100} onChange={(e)=>updateFilters({q:e.target.value})}/>
              </label>
              <div className="discover-city"><CityPicker city={city} options={cities} change={(value)=>updateFilters({city:value})} allowAll/></div>
              {signedIn && <div className="discover-mobile-bell"><NotificationBell mobile/></div>}
            </div>
          </div>
          <div className="filters discover-filters">
            <div className="chips discover-chips" aria-label="Categories" role="group">
              {loading ? <>{Array.from({length:5},(_,index)=><span key={index} className="chip skeleton-chip skeleton-fill" aria-hidden="true"/>)}</>
                : categories.map((item)=><button type="button" className={category === item ? 'chip selected' : 'chip'}
                onClick={()=>updateFilters({category:item === ALL ? undefined : item})} aria-pressed={category === item} key={item}>{item === ALL ? 'All' : item}</button>)}
            </div>
          </div>
          {!loading && !unavailable && !results.length && <p className="empty" role="status">No events match these filters.</p>}
          {loading ? <div className="grid" role="status" aria-label="Loading events"><EventCardSkeletons/></div>
            : <div className="grid">{results.map(card)}</div>}
        </section>}
      </main>
    </div>

    {(sandbox || demo) && <p className="wrap storefront-environment">{sandbox ? 'Local test environment' : 'Sample events'}</p>}
    <MobileNavigation current={tab} browse={browse}/>
    {accountPrompt && <AuthEntry key={accountPrompt} close={()=>setAccountPrompt(null)}
      mode={accountPrompt === 'sign-up' || accountPrompt === 'promoters' ? 'sign-up' : 'sign-in'}
      context={accountPrompt === 'promoters' ? accessContext.promoters : accountPrompt === 'discover' ? 'Sign in to discover events.' : undefined}
      returnTo={accountPrompt === 'discover' ? discoverHref() : accountPrompt === 'promoters' || accountPrompt === 'profile' ? '/'+accountPrompt : '/'}/>}
  </>;
}

function CityPicker({city,options,change,allowAll=false,iconOnly=false}:{
  city:string;options:string[];change:(city:string)=>void;allowAll?:boolean;iconOnly?:boolean;
}) {
  return <label className={iconOnly ? 'city-picker-icon' : 'city city-picker'} title={iconOnly ? `Location: ${city}` : undefined}>
    <MapPin size={17} aria-hidden="true"/>
    <select aria-label={allowAll ? 'Filter by city' : 'Browse events in your city'} value={city} onChange={(e)=>change(e.target.value)}>
      {allowAll && <option value="">All cities</option>}
      {options.map((item)=><option key={item} value={item}>{item}</option>)}
    </select>
    {!iconOnly && <ChevronDown size={14} aria-hidden="true"/>}
  </label>;
}
