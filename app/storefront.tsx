'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense,use,useEffect,useLayoutEffect,useMemo,useState,type FormEvent,type MouseEvent } from 'react';
import { ChevronDown,ChevronRight,Search } from 'lucide-react';
import { appHomePath } from '@/lib/browser-landing';
import { collections,discoverHref,type DiscoverFilters,type Event } from '@/lib/catalog';
import { supportEmailHref } from '@/lib/help';
import { profileComplete } from '@/lib/profile';
import { cityFeaturedEvents,locationKey as cityKey,matchesEventSearch,recommendedEvents,type SearchInterest } from '@/lib/event-discovery';
import type { storefrontCatalog } from '@/lib/server/storefront-catalog';
import { AuthEntry,accessContext } from './auth-entry';
import { useAccount } from './account';
import { useActivity } from './activity';
import { Avatar } from './avatar';
import { automaticCityOption,useBrowseLocation } from './browse-location';
import { EventCard } from './event-card';
import { DesktopLanding } from './landing';
import { DesktopRail } from './desktop-rail';
import { useMobileLayout } from './mobile-screen';
import { MobileNavigation } from './mobile-navigation';
import { NotificationBell } from './notification-bell';
import { useSavedEvents } from './saved-events';
import { EventCardSkeletons,HomeCatalogSkeleton } from './page-skeleton';
import { VenueIcon } from './venue-icon';
import { DocsBrowserLink } from './docs-browser';
import { HomeTour } from './home-tour';

type Catalog = Awaited<ReturnType<typeof storefrontCatalog>>;
type CatalogInfo = Pick<Catalog,'demo'|'sandbox'> & {cities:string[];source:Promise<Catalog>};
type Browse = (page:'home'|'discover',filters?:DiscoverFilters)=>void;
const ALL = 'All events';
const ALL_CITIES = '@all';
const FOLLOWING_CITY = '@following';
const emptyCities:string[] = [];

function homeLocation(chosen:string,profileCity:string,cities:string[]) {
  return chosen || cities.find(city=>cityKey(city)===cityKey(profileCity)) || profileCity
    || (cities.includes('Lagos') ? 'Lagos' : cities[0]) || 'Lagos';
}

export function Storefront({catalog,promptForProfile,initialMemberLayout,beta}:{catalog:Promise<Catalog>;promptForProfile:boolean;initialMemberLayout:boolean;beta:boolean}) {
  const [accountPrompt,setAccountPrompt] = useState<'sign-in'|'sign-up'|'promoters'|'profile'|'discover'|null>(promptForProfile ? 'profile' : null);
  const [homeSearch,setHomeSearch] = useState('');
  const [info,setInfo] = useState<CatalogInfo>();
  const params = useSearchParams();
  const tab = params.get('tab') === 'discover' ? 'discover' : 'home';
  const category = params.get('category') || ALL;
  const cityFilter = params.get('city') ?? '';
  const query = params.get('q') ?? '';
  const collection = collections.find(([key])=>key===params.get('collection'))?.[0];
  const {ready,signedIn,accountId,profile,profileLoading} = useAccount();
  const {setHomeCity} = useActivity();
  const mobile = useMobileLayout();
  const isHome = tab==='home';
  const restoringAccount = !ready || (signedIn && profileLoading) || (mobile && !signedIn);
  const desktopMemberLayout = signedIn || (!ready && initialMemberLayout);
  const mobileMemberLayout = signedIn || restoringAccount;
  const loading = info?.source!==catalog || (isHome && restoringAccount);
  const cities = info?.cities ?? emptyCities;
  const {manualCity,detectedCity,chooseCity} = useBrowseLocation(cities);
  const homeCity = homeLocation(manualCity || detectedCity,profile?.city.trim() ?? '',cities);
  const discoverCity = cityFilter===ALL_CITIES ? '' : cityFilter || homeCity;
  const cityOptions = [...new Set([homeCity,discoverCity,...cities,'Undisclosed'].filter(Boolean))];
  const firstName = profile?.fullName.trim().split(/\s+/)[0];
  const activeFilters = {city:cityFilter,category:category===ALL ? undefined : category,collection,q:query};
  const collectionTitle = collections.find(([key])=>key===collection)?.[1];

  useEffect(()=>{
    if (manualCity!==undefined && !profileLoading) setHomeCity(manualCity || detectedCity || profile?.city.trim() || '');
  },[manualCity,detectedCity,profile?.city,profileLoading,setHomeCity]);

  useLayoutEffect(()=>{
    if (!isHome) return;
    const reset = ()=>window.scrollTo({top:0,left:0,behavior:'instant'});
    reset();
    const frame = requestAnimationFrame(reset);
    return ()=>cancelAnimationFrame(frame);
  },[isHome]);

  function browse(page:'home'|'discover',filters:DiscoverFilters = {}) {
    const next = page==='home' ? appHomePath : discoverHref(filters);
    if (window.location.pathname+window.location.search!==next) window.history.pushState(null,'',next);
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

  return <>
    <a className="skip" href="#main-content">Skip to content</a>
    {isHome && <header className="desktop-top storefront-header" data-signed-in={desktopMemberLayout} data-beta={beta}><div className="storefront-header-inner">
      <Link href={appHomePath} className="storefront-wordmark" aria-label={beta ? 'Outsyd Beta home' : 'Outsyd home'} onClick={openHome}>
        <img src="/assets/outsyd-mark-dark.svg" alt="" width="142" height="36"/>
        {beta && <span className="workspace-beta-label">Beta</span>}
      </Link>
      <form className="storefront-search" role="search" onSubmit={search}>
        <button aria-label="Search events"><Search size={19} aria-hidden="true"/></button>
        <input type="search" value={homeSearch} maxLength={100} onChange={event=>setHomeSearch(event.target.value)} placeholder="Search events" aria-label="Search events"/>
      </form>
      {desktopMemberLayout ? <div className="storefront-tools" aria-label="Location and notifications" inert={restoringAccount}>
        <CityPicker city={homeCity} options={cityOptions} change={chooseCity} automatic={!manualCity} loading={restoringAccount && !profile}/>
        <NotificationBell/>
      </div> : <>
        <div className="storefront-guest-location"><CityPicker city={homeCity} options={cityOptions} change={chooseCity} automatic={!manualCity}/></div>
        <nav className="storefront-links" aria-label="Browse Outsyd">
          <button type="button" aria-haspopup="dialog" onClick={()=>setAccountPrompt('discover')}>Discover Events</button>
          <Link href="/promoters" onClick={event=>{
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            event.preventDefault();setAccountPrompt('promoters');
          }}>For Promoters</Link>
          <a href={supportEmailHref}>Contact Support</a>
          <DocsBrowserLink>Docs</DocsBrowserLink>
        </nav>
        <div className="storefront-auth">
          <button type="button" onClick={()=>setAccountPrompt('sign-in')}>Log in</button>
          <button type="button" onClick={()=>setAccountPrompt('sign-up')}>Sign Up</button>
        </div>
      </>}
    </div></header>}
    {isHome && <header className="mobile-top">
      <div className="wrap mobile-top-inner">
        {mobileMemberLayout ? <>
          <div className="mobile-welcome" inert={restoringAccount}>
            <Link href="/profile" aria-label="Open your profile"><Avatar profile={profile} size={44}/></Link>
            {restoringAccount && !profile ? <span className="home-welcome-placeholder skeleton-fill" aria-hidden="true"/>
              : <strong>{firstName ? 'Hello, '+firstName+'!' : 'Welcome to Outsyd'}</strong>}
          </div>
          <div className="mobile-home-tools" inert={restoringAccount}>
            <CityPicker city={homeCity} options={cityOptions} change={chooseCity} automatic={!manualCity} loading={restoringAccount && !profile}/>
            <NotificationBell mobile/>
          </div>
        </> : <button type="button" className="mobile-home-mark" aria-label="Outsyd home" onClick={()=>browse('home')}>
          <img src="/assets/outsyd-mark.svg" alt="" width="156" height="36"/>
        </button>}
      </div>
    </header>}

    <div className="desktop-shell wrap storefront-shell" data-view={tab} data-signed-in={desktopMemberLayout}>
      {(!isHome || desktopMemberLayout) && <DesktopRail current={tab} browse={browse} pending={!ready}/>}
      <main id="main-content" data-mobile-page={tab} tabIndex={-1} aria-busy={loading}>
        {isHome ? loading && <HomeCatalogSkeleton signedIn={desktopMemberLayout}/>
          : <section id="discover" className="discover" aria-labelledby="events-heading">
            <div className="discover-heading">
              <div><h1 id="events-heading">{collectionTitle ?? 'Discover'}</h1>
                {collectionTitle && <button type="button" className="plain" onClick={()=>updateFilters({collection:undefined})}>All collections</button>}</div>
              <div className="discover-search-row">
                <label className="search"><Search size={19} aria-hidden="true"/>
                  <input type="search" placeholder="Search events" aria-label="Search events" value={query} maxLength={100} onChange={event=>updateFilters({q:event.target.value})}/>
                </label>
                <div className="discover-city"><CityPicker city={discoverCity} options={cityOptions}
                  change={value=>updateFilters({city:value===automaticCityOption ? undefined : value || ALL_CITIES})}
                  automatic={!cityFilter} allowAll loading={loading}/></div>
                {signedIn && <div className="discover-mobile-bell"><NotificationBell mobile/></div>}
              </div>
            </div>
            {loading && <div role="status" aria-label="Loading events">
              <div className="filters discover-filters"><div className="chips discover-chips">
                {Array.from({length:5},(_,index)=><span key={index} className="chip skeleton-chip skeleton-fill" aria-hidden="true"/>)}
              </div></div>
              <div className="grid"><EventCardSkeletons/></div>
            </div>}
            <Suspense fallback={null}>
              <CatalogContent catalog={catalog} onReady={setInfo} isHome={false} loading={loading} homeCity={homeCity}
                discoverCity={discoverCity} browse={browse} filters={activeFilters} updateFilters={updateFilters}/>
            </Suspense>
          </section>}
        {isHome && <Suspense fallback={null}>
          <CatalogContent catalog={catalog} onReady={setInfo} isHome loading={loading} homeCity={homeCity}
            browse={browse} filters={activeFilters} updateFilters={updateFilters}/>
        </Suspense>}
      </main>
    </div>

    {!loading && (info?.sandbox || info?.demo) && <p className="wrap storefront-environment">{info.sandbox ? 'Local test environment' : 'Sample events'}</p>}
    <MobileNavigation current={tab} browse={browse}/>
    {isHome && !loading && !accountPrompt && accountId && profileComplete(profile) && <HomeTour key={accountId}/>}
    {accountPrompt && <AuthEntry key={accountPrompt} close={()=>setAccountPrompt(null)}
      mode={accountPrompt==='sign-up' || accountPrompt==='promoters' ? 'sign-up' : 'sign-in'}
      context={accountPrompt==='promoters' ? accessContext.promoters : accountPrompt==='discover' ? 'Sign in to discover events.' : undefined}
      returnTo={accountPrompt==='discover' ? discoverHref() : accountPrompt==='promoters' || accountPrompt==='profile' ? '/'+accountPrompt : appHomePath}/>}
  </>;
}

function CatalogContent({catalog,onReady,isHome,loading,homeCity,discoverCity='',browse,filters,updateFilters}:{
  catalog:Promise<Catalog>;onReady:(info:CatalogInfo)=>void;isHome:boolean;loading:boolean;homeCity:string;
  discoverCity?:string;browse:Browse;filters:DiscoverFilters;updateFilters:(changes:DiscoverFilters)=>void;
}) {
  const data = use(catalog);
  const {events,unavailable} = data;
  const info = useMemo(()=>({
    source:catalog,demo:data.demo,sandbox:data.sandbox,
    cities:[...new Set(events.map(item=>item.city.trim().replace(/^./,letter=>letter.toUpperCase())))].sort(),
  }),[catalog,data,events]);
  useLayoutEffect(()=>onReady(info),[info,onReady]);
  const {signedIn,profile} = useAccount();
  const {savedIds,toggleSaved} = useSavedEvents();
  const {api,accountId} = useAccount();
  const [searchHistory,setSearchHistory] = useState<{accountId:string;interests:SearchInterest[]}>();
  const results = useMemo(()=>{
    const {category,collection,q} = filters;
    return isHome ? [] : events.filter(item=>
      (!category || item.category===category) && (!discoverCity || cityKey(discoverCity)===cityKey(item.city))
      && (!collection || item.collections?.some(key=>key===collection)) && matchesEventSearch(item,q ?? ''));
  },[events,filters.category,discoverCity,filters.collection,filters.q,isHome]);

  useEffect(()=>{
    if (!accountId || !isHome) return;
    const controller = new AbortController();
    api<{interests:SearchInterest[]}>('/api/search-interests',{signal:controller.signal})
      .then(({interests})=>{if (!controller.signal.aborted) setSearchHistory({accountId,interests});})
      .catch(()=>{});
    return ()=>controller.abort();
  },[accountId,api,isHome]);

  useEffect(()=>{
    if (!accountId || isHome || (filters.q?.trim().length ?? 0)<3 || !results.length) return;
    const eventCategories = [...new Set(results.map(item=>cityKey(item.category)))].slice(0,12);
    const timer = setTimeout(()=>{
      void api('/api/search-interests',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(eventCategories)}).catch(()=>{});
    },750);
    return ()=>clearTimeout(timer);
  },[accountId,api,filters.q,isHome,results]);

  const categories = [ALL,...new Set(events.map(item=>item.category))];
  const card = (item:Event)=><EventCard key={item.id} event={item} toggle={toggleSaved} homeCard={isHome}
    from={isHome ? appHomePath : discoverHref(filters)} saved={Boolean(savedIds?.includes(item.id))}/>;

  if (!isHome) {
    const {category} = filters;
    return <div hidden={loading}>
      <div className="filters discover-filters">
        <div className="chips discover-chips" aria-label="Categories" role="group">
          {categories.map(item=>{
            const selected = (category ?? ALL)===item;
            return <button type="button" className={selected ? 'chip selected' : 'chip'} aria-pressed={selected}
              key={item} onClick={()=>updateFilters({category:item===ALL ? undefined : item})}>{item===ALL ? 'All' : item}</button>;
          })}
        </div>
      </div>
      {unavailable ? <p className="empty" role="status">Events are temporarily unavailable.</p>
        : !results.length && <p className="empty" role="status">No events match these filters.</p>}
      <div className="grid">{results.map(card)}</div>
    </div>;
  }

  const localEvents = events.filter(item=>cityKey(item.city)===cityKey(homeCity));
  const featured = cityFeaturedEvents(localEvents,homeCity,data.allowTestFeatured);
  const recommended = recommendedEvents(localEvents,profile?.interests ?? [],searchHistory?.accountId===accountId ? searchHistory?.interests ?? [] : []);
  const eventsForYou = recommended.length ? recommended : localEvents.filter(event=>event.preview_only);
  const regional = [...events].sort((a,b)=>Number(cityKey(b.city)===cityKey(homeCity))-Number(cityKey(a.city)===cityKey(homeCity)));
  const popular = regional.filter(item=>item.collections?.includes('popular'));
  const popularEvents = popular.length ? popular : regional;

  return <div hidden={loading} className="home-results">
    {unavailable && <p className="empty" role="status">Events are temporarily unavailable.</p>}
    <h1 className="visually-hidden">{signedIn ? 'Outsyd events' : 'Go Outsyd, Have Fun'}</h1>
    {categories.length>1 && <div className="chips mobile-home-chips" aria-label="Browse categories" role="group">
      {categories.map(item=><button type="button" className={item===ALL ? 'chip selected' : 'chip'} key={item}
        onClick={()=>browse('discover',{category:item})}>{item===ALL ? 'All' : item}</button>)}
    </div>}
    <DesktopLanding key={homeCity} events={featured} signedIn={signedIn} visible={!loading} savedIds={savedIds} toggleSaved={toggleSaved}
      browse={()=>browse('discover',{city:homeCity})}/>
    <div className="home-catalog">
      {popularEvents.length>0 && <section className="event-shelf desktop-popular" aria-labelledby="popular-events-heading">
        <div className="shelf-heading"><h2 id="popular-events-heading">Popular Events</h2>
          <button type="button" className="plain" onClick={()=>browse('discover',{collection:popular.length ? 'popular' : undefined})}>See all <ChevronRight size={17} aria-hidden="true"/></button>
        </div>
        <div className="shelf-items">{popularEvents.slice(0,5).map(card)}</div>
      </section>}
      <section className="event-shelf" aria-labelledby="city-events-heading">
        <div className="shelf-heading"><h2 id="city-events-heading">Events for you</h2>
          {eventsForYou.length>0 && <button type="button" className="plain" onClick={()=>browse('discover',{city:homeCity})}>See all</button>}
        </div>
        {eventsForYou.length ? <div className="shelf-items">{eventsForYou.slice(0,6).map(card)}</div>
          : !unavailable && <p className="empty">No events with tickets available{cityKey(homeCity)==='undisclosed' ? '.' : ` in ${homeCity}.`}</p>}
      </section>
      {collections.map(([key,label])=>{
        const items = regional.filter(item=>item.collections?.includes(key));
        if (!items.length) return null;
        return <section className="event-shelf" data-home-collection={key} key={key} aria-labelledby={'shelf-'+key}>
          <div className="shelf-heading"><h2 id={'shelf-'+key}>{label}</h2>
            <button type="button" className="plain" onClick={()=>browse('discover',{collection:key})}>See all</button></div>
          <div className="shelf-items">{items.slice(0,6).map(card)}</div>
        </section>;
      })}
    </div>
  </div>;
}

function CityPicker({city,options,change,automatic,allowAll=false,loading=false}:{
  city:string;options:string[];change:(city:string)=>void;automatic:boolean;allowAll?:boolean;loading?:boolean;
}) {
  return <label className={allowAll ? 'city city-picker' : 'city city-picker home-city-picker'} data-loading={loading}>
    <VenueIcon size={16}/>
    <select aria-label={allowAll ? 'Filter by city' : 'Browse events in your city'} value={automatic ? FOLLOWING_CITY : city} disabled={loading} onChange={event=>change(event.target.value)}>
      {automatic && <option value={FOLLOWING_CITY} disabled>{city} · Home location</option>}
      <option value={automaticCityOption}>{allowAll ? 'Use home location' : 'Use current location'}</option>
      {allowAll && <option value="">All cities</option>}
      {options.map(item=><option key={item} value={item}>{item}</option>)}
    </select>
    {!allowAll && <span aria-hidden="true" className={loading ? 'city-picker-placeholder skeleton-fill' : 'city-picker-value'}>{loading ? null : city}</span>}
    <ChevronDown className="city-picker-arrow" size={13} aria-hidden="true"/>
  </label>;
}
