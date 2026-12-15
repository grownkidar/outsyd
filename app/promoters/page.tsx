import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { DesktopRail } from '../desktop-rail';
import { MobileNavigation } from '../mobile-navigation';
import { PageAccess } from '../page-access';
import { proReferencePrefix } from '@/lib/pro-plans';
import { ticketId } from '@/lib/ticket-view';
import { PromoterPortal } from './promoter-portal';
import { Suspense } from 'react';
import { PageSkeleton } from '../page-skeleton';

export const metadata: Metadata = {title:'Outsyd Pro for Promoters | Outsyd'};

type SearchParams = Promise<{reference?:string|string[];view?:string|string[]}>;

export default function PromotersPage({searchParams}:{searchParams:SearchParams}) {
  return <>
    <div className="desktop-shell wrap promoters-desktop">
      <DesktopRail current="promoters"/>
      <main className="workspace-main pro-page">
        <Link className="plain pro-mobile-back" href="/profile"><ArrowLeft size={19} aria-hidden="true"/> Profile</Link>
        <h1 className="pro-wordmark"><img src="/assets/outsyd-mark.svg" alt="Outsyd" className="rail-mark-light" width="155" height="36"/>
          <img src="/assets/outsyd-mark-dark.svg" alt="Outsyd" className="rail-mark-dark" width="155" height="36"/> Pro</h1>
        <section className="profile-panel stack pro-mobile-message">
          <h2>Open Outsyd on your PC</h2><p>Use a desktop or laptop to register as a promoter and manage your plan.</p>
        </section>
        <div className="pro-desktop-content">
          <Suspense fallback={<PageSkeleton variant="promoters"/>}><Portal searchParams={searchParams}/></Suspense>
        </div>
      </main>
    </div>
    <MobileNavigation current="profile"/>
  </>;
}

async function Portal({searchParams}:{searchParams:SearchParams}) {
  const {reference,view} = await searchParams;
  const checkout = typeof reference==='string' && reference.startsWith(proReferencePrefix)
    && ticketId.test(reference.slice(proReferencePrefix.length)) ? reference : undefined;
  const returnQuery = checkout ? 'reference='+encodeURIComponent(checkout)
    : view==='plans' || view==='profile' || view==='earnings' ? 'view='+view : undefined;
  return <PageAccess page="promoters" returnQuery={returnQuery}>
    <PromoterPortal reference={checkout} showPlans={view==='plans'} showProfile={view==='profile'} showEarnings={view==='earnings'}/>
  </PageAccess>;
}
