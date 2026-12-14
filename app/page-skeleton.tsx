import { ChevronRight } from 'lucide-react';

type Variant = 'tickets'|'ticket-detail'|'profile'|'saved'|'promoters'|'notifications'|'settings'|'collectibles';
const items = [0,1,2];

function Lines() {
  return <span className="skeleton-lines"><i/><i/></span>;
}

export function EventCardSkeletons({count=3,home=false}:{count?:number;home?:boolean}) {
  return Array.from({length:count},(_,index)=><article key={index} className="card" aria-hidden="true">
    <div className="card-action">
      <div className="card-img skeleton-fill">
        {home && <span className="label skeleton-card-label"/>}
      </div>
      <div className="card-content">
        {home ? <>
          <span className="item-date skeleton-card-line"/>
          <h3 className="skeleton-card-title"><span className="skeleton-card-line"/></h3>
          <span className="place skeleton-card-line"/>
          <span className="card-city skeleton-card-line"/>
          <div className="card-footer"><span className="skeleton-card-line"/><span className="card-arrow skeleton-fill"/></div>
        </> : <Lines/>}
      </div>
    </div>
    {home && <span className="save-event skeleton-fill"/>}
  </article>);
}

export function HomeCatalogSkeleton({signedIn}:{signedIn:boolean}) {
  return <div className="home-skeleton" role="status" aria-label="Loading events">
    <div className="chips mobile-home-chips" aria-hidden="true">
      {Array.from({length:5},(_,index)=><span className="chip skeleton-chip skeleton-fill" key={index}/>)}
    </div>
    <div className="desktop-landing" data-signed-in={signedIn} aria-hidden="true">
      <div className="featured-events">
        <div className="featured-heading"><h2>Featured Events</h2><span className="plain muted">See all</span></div>
        <div className="featured-slide">
          <div className="landing-feature skeleton-feature">
            <div className="landing-feature-content">
              <div className="landing-feature-details">
                <span className="landing-feature-date skeleton-card-line"/>
                <strong className="skeleton-card-title"><span className="skeleton-card-line"/></strong>
                <span className="place skeleton-card-line"/>
              </div>
              <span className="landing-feature-arrow skeleton-fill"/>
            </div>
          </div>
          <span className="save-event skeleton-fill"/>
        </div>
        <div className="featured-controls">
          <span className="featured-control rotation-control skeleton-fill"/>
          <span className="featured-position skeleton-feature-position skeleton-fill"/>
          <div className="featured-arrows"><span className="featured-control skeleton-fill"/><span className="featured-control skeleton-fill"/></div>
        </div>
      </div>
    </div>
    <div className="home-catalog">
      <section className="event-shelf desktop-popular">
        <div className="shelf-heading"><h2>Popular Events</h2><span className="plain muted">See all <ChevronRight size={17} aria-hidden="true"/></span></div>
        <div className="shelf-items"><EventCardSkeletons count={5} home/></div>
      </section>
      <section className="event-shelf">
        <div className="shelf-heading"><h2>Events for you</h2><span className="plain muted">See all</span></div>
        <div className="shelf-items"><EventCardSkeletons count={6} home/></div>
      </section>
    </div>
  </div>;
}

export function PageSkeleton({variant}:{variant:Variant}) {
  if (variant==='saved') {
    return <div className="grid" role="status" aria-label="Loading saved events">
      <EventCardSkeletons/>
    </div>;
  }
  if (variant==='collectibles') return <div className="collectible-list" role="status" aria-label="Loading collectibles">
    {items.map(item=><article className="profile-panel collectible-card" data-artwork="true" aria-hidden="true" key={item}>
      <div className="collectible-photo skeleton-fill"/><div className="stack collectible-copy"><Lines/><Lines/></div>
    </article>)}
  </div>;
  if (variant==='profile') return <div className="profile-columns" role="status" aria-label="Loading profile">
    <section className="profile-panel stack" aria-hidden="true">
      <div className="profile-photo"><span className="skeleton-avatar skeleton-profile-photo"/><Lines/></div>
      {items.map(item=><div className="settings-row" key={item}><Lines/></div>)}
    </section>
    <section className="profile-panel stack" aria-hidden="true">
      {items.map(item=><div className="settings-row" key={item}><Lines/></div>)}
    </section>
  </div>;
  if (variant==='ticket-detail') return <div className="ticket-detail" role="status" aria-label="Loading ticket">
    <div className="ticket-stub" aria-hidden="true">
      <div className="ticket-detail-photo skeleton-fill"/><div className="ticket-stub-paper"><Lines/></div>
    </div>
  </div>;
  if (variant==='promoters') return <div className="profile-panel pro-panel pro-registration-skeleton stack" role="status" aria-label="Loading Outsyd Pro">
    <Lines/><Lines/><span className="skeleton-fill skeleton-button" aria-hidden="true"/>
  </div>;
  if (variant==='tickets') return <div className="ticket-list" role="status" aria-label="Loading tickets">
    {items.map(item=><div className="ticket-list-card" aria-hidden="true" key={item}>
      <span className="ticket-thumbnail skeleton-fill"/><Lines/><span className="skeleton-fill skeleton-badge"/>
    </div>)}
  </div>;
  return <div className={variant==='settings' ? 'settings-stack' : 'notification-list'} role="status" aria-label="Loading">
    {items.map(item=><div className={variant==='settings' ? 'profile-panel stack' : 'notification-item'} aria-hidden="true" key={item}>
      {variant==='notifications' && <span className="activity-icon skeleton-fill"/>}<Lines/>
    </div>)}
  </div>;
}
