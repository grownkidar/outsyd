import Link from 'next/link';
import { ticketId } from '@/lib/ticket-view';
import { DesktopRail } from '../../desktop-rail';
import { MobileNavigation } from '../../mobile-navigation';
import { PageAccess } from '../../page-access';
import { CheckIn } from './check-in';

export default async function CheckInPage({searchParams}:{searchParams:Promise<{event?:string|string[]}>}) {
  const {event} = await searchParams;
  return <><div className="desktop-shell wrap" data-workspace-root="true">
    <DesktopRail current="promoters"/>
    <main className="workspace-main profile-page">
      <h1>Event check-in</h1>
      {typeof event==='string' && ticketId.test(event) ? <PageAccess page="promoters" returnPath={'/promoters/check-in?event='+event}>
        <CheckIn event={event}/>
      </PageAccess> : <div className="profile-panel stack"><p>Choose an event from your promoter workspace.</p><Link className="plain" href="/promoters">Promoter workspace</Link></div>}
    </main>
  </div><MobileNavigation current="profile"/></>;
}
