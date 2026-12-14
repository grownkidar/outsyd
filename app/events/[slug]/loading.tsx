import { DesktopRail } from '../../desktop-rail';
import { ArrowLeft } from 'lucide-react';

export default function Loading() {
  return <>
    <header className="event-top wrap"><span className="event-back" aria-hidden="true"><ArrowLeft size={21}/></span><span>About Event</span></header>
    <div className="desktop-shell wrap">
      <DesktopRail current="discover"/>
      <main className="event-page" role="status" aria-label="Loading event">
        <div className="event-layout">
          <article className="event-information" aria-hidden="true">
            <div className="event-cover skeleton-fill"/>
            <div className="event-title-row"><span className="event-loading-title skeleton-fill"/><span className="skeleton-fill skeleton-badge"/></div>
            <div className="event-facts"><span className="skeleton-lines"><i/><i/></span><span className="skeleton-lines"><i/><i/></span></div>
          </article>
          <section className="event-tickets profile-panel stack" aria-hidden="true">
            <h2>Tickets</h2><span className="skeleton-button skeleton-fill"/>
          </section>
        </div>
      </main>
    </div>
  </>;
}
