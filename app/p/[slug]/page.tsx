import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft,ArrowUpRight } from 'lucide-react';
import { VenueIcon } from '../../venue-icon';
import { ProBadge } from '../../pro-badge';
import { Avatar } from '../../avatar';
import { appHomePath,browserLandingPath } from '@/lib/browser-landing';
import { discoverHref,eventDate,eventHref,promoterSlugPattern } from '@/lib/catalog';
import { organizerSchema,promoterCategoryLabel } from '@/lib/organizer';
import { publicPromoter } from '@/lib/server/db';
import { hasHostedDatabase } from '@/lib/server/mode';
import { DesktopRail } from '../../desktop-rail';
import { MobileNavigation } from '../../mobile-navigation';
import { safeReturnPath } from '../../return-path';

export const dynamic = 'force-dynamic';

export default async function PromoterProfilePage({params,searchParams}:{params:Promise<{slug:string}>;searchParams:Promise<{from?:string|string[]}>}) {
  const [{slug},{from}] = await Promise.all([params,searchParams]);
  if (!hasHostedDatabase() || !promoterSlugPattern.test(slug)) notFound();
  const profile = await publicPromoter(slug);
  if (!profile) notFound();
  const category = organizerSchema.shape.category.safeParse(profile.category);
  const website = organizerSchema.shape.website.safeParse(profile.website).data;
  const social = organizerSchema.shape.social.safeParse(profile.social).data;
  const origin = safeReturnPath(typeof from==='string' ? from : null);
  const discover = discoverHref();
  const backHref = origin.startsWith('/p/') || (origin===appHomePath && from!==appHomePath && from!==browserLandingPath) ? discover : origin;
  const backLabel = backHref.startsWith('/events/') ? 'Back to event'
    : backHref.startsWith('/promoters') ? 'Back to promoter workspace'
    : backHref===discover ? 'Back to Discover' : backHref===appHomePath ? 'Back to Home' : 'Back';
  const now = Date.now();
  const upcoming = profile.events.filter(event=>Date.parse(event.starts_at)>now).reverse();
  const ongoing = profile.events.filter(event=>Date.parse(event.starts_at)<=now && Date.parse(event.ends_at ?? '')>now);
  const past = profile.events.filter(event=>Date.parse(event.starts_at)<=now && !(Date.parse(event.ends_at ?? '')>now));
  const sections = [['Happening now',ongoing],['Upcoming',upcoming],['Past events',past]] as const;
  return <><div className="desktop-shell wrap" data-workspace-root="true">
    <DesktopRail current="promoters"/>
    <main className="workspace-main profile-page public-promoter-page">
      <header className="promoter-profile-heading">
        <Link href={backHref} className="plain"><ArrowLeft size={18} aria-hidden="true"/> {backLabel}</Link>
        <h1>Promoter profile</h1>
      </header>
      <div className="profile-columns">
        <section className="profile-panel stack" aria-labelledby="promoter-name">
          <div className="profile-photo">
            <Avatar image={profile.avatar} size={82}/>
            <h2 id="promoter-name" className="promoter-profile-name">
              {profile.name}<ProBadge state={profile.badge} compact/>
            </h2>
          </div>
          <h3>Promoter information</h3>
          <dl className="profile-detail-list">
            {category.success && <div><dt>Promoter type</dt><dd>{promoterCategoryLabel(category.data)}</dd></div>}
            <div><dt>City</dt><dd className="event-promoter"><VenueIcon size={16}/> {profile.city}</dd></div>
            {website && <div><dt>Website</dt><dd><a className="plain promoter-website" href={website} rel="noopener noreferrer" target="_blank">
              <span>{new URL(website).host}</span><ArrowUpRight size={15} aria-hidden="true"/>
            </a></dd></div>}
          </dl>
          {profile.bio && <p>{profile.bio}</p>}
          {social && <div className="pro-actions"><a className="plain" href={social} rel="noopener noreferrer" target="_blank">Social profile</a></div>}
        </section>
        <section className="profile-panel pro-panel promoter-public-events" aria-labelledby="promoter-events">
          <div className="pro-heading"><h2 id="promoter-events">Events</h2><span className="muted">{profile.events.length} published</span></div>
          {!profile.events.length && <p className="muted">No published events yet.</p>}
          {sections.map(([title,events])=>events.length>0 && <div key={title} className="stack">
            <h3>{title}</h3>
            {events.map(event=><Link className="pro-event-row" href={eventHref(event.slug)} key={event.id}>
              <img src={event.image_url} width={80} height={64} alt="" loading="lazy"/>
              <div><h4>{event.title}</h4><p className="muted">{eventDate(event.starts_at)} · {event.city}{event.preview_only ? ' · Preview event' : ''}</p></div>
            </Link>)}
          </div>)}
        </section>
      </div>
    </main>
  </div><MobileNavigation current="discover"/></>;
}
