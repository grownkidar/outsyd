import Link from 'next/link';
import { notFound } from 'next/navigation';
import { VenueIcon } from '../../venue-icon';
import { ProBadge } from '../../pro-badge';
import { eventDate,eventHref } from '@/lib/catalog';
import { publicPromoter } from '@/lib/server/db';
import { hasHostedDatabase } from '@/lib/server/mode';
import { DesktopRail } from '../../desktop-rail';
import { MobileNavigation } from '../../mobile-navigation';

export const dynamic = 'force-dynamic';

export default async function PromoterProfilePage({params}:{params:Promise<{slug:string}>}) {
  const {slug} = await params;
  if (!hasHostedDatabase() || !/^[a-z0-9_]{3,24}$/.test(slug)) notFound();
  const profile = await publicPromoter(slug);
  if (!profile) notFound();
  return <><div className="desktop-shell wrap" data-workspace-root="true">
    <DesktopRail current="promoters"/>
    <main className="workspace-main profile-page public-promoter-page">
      <header className="profile-panel pro-panel"><h1>{profile.name}</h1>
        <ProBadge state={profile.badge}/>
        <p className="event-promoter"><VenueIcon size={16}/> {profile.city}</p>
        {profile.bio && <p>{profile.bio}</p>}
      </header>
      <section className="profile-panel pro-panel"><h2>Upcoming events</h2>
        {!profile.events.length && <p className="muted">New events will appear here when they go on sale.</p>}
        {profile.events.map(event=><Link className="pro-event-row" href={eventHref(event.slug)} key={event.id}>
          <img src={event.image_url} width={80} height={64} alt=""/>
          <div><h3>{event.title}</h3><p className="muted">{eventDate(event.starts_at)} · {event.city}</p></div>
        </Link>)}
      </section>
    </main>
  </div><MobileNavigation current="discover"/></>;
}
