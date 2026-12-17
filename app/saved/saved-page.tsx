'use client';

import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { discoverHref,type Event } from '@/lib/catalog';
import { PageAccess } from '../page-access';
import { PageSkeleton } from '../page-skeleton';
import { WorkspacePage } from '../workspace-page';
import { EventCard } from '../event-card';
import { useSavedEvents } from '../saved-events';

export function SavedPage({events,unavailable}: {events:Event[]; unavailable:boolean}) {
  return <WorkspacePage page="saved" title="Saved events">
    <PageAccess page="saved" desktopOnly>
      <SavedEvents events={events} unavailable={unavailable}/>
    </PageAccess>
  </WorkspacePage>;
}

function SavedEvents({events,unavailable}: {events:Event[]; unavailable:boolean}) {
  const {savedIds,toggleSaved} = useSavedEvents();
  if (unavailable) return <p className="notice">The event catalog is temporarily unavailable.</p>;
  if (savedIds === null) return <PageSkeleton variant="saved"/>;
  const saved = events.filter((item) => savedIds.includes(item.id));
  if (!saved.length) return <div className="empty saved-empty">
    <p>Save events you want to come back to.</p>
    <Link href={discoverHref()} className="button secondary">Discover events <ArrowRight size={17} aria-hidden="true"/></Link>
  </div>;
  return <div className="grid">
    {saved.map((item) => <EventCard key={item.id} event={item} toggle={toggleSaved} saved/>)}
  </div>;
}
