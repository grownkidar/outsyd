import type { Metadata } from 'next';
import Link from 'next/link';
import { connection } from 'next/server';
import { paystackTestMode } from '@/lib/server/mode';
import { WorkspacePage } from '../../workspace-page';
import { PageAccess } from '../../page-access';
import { OrganizerReview } from './organizer-review';

export const metadata:Metadata = {title:'Promoter management | Outsyd',robots:{index:false,follow:false}};

export default async function Page() {
  await connection();
  return <WorkspacePage page="profile" title="Promoter management" backHref="/promoters" backLabel="Outsyd Pro">
    <PageAccess page="promoters" returnPath="/admin/promoters">
      <div className="stack"><Link href="/admin/featured-events" className="plain">Manage Featured Events</Link>
        <Link href="/admin/ticket-monitor" className="plain">Ticket activity</Link>
        <Link href="/admin/maintenance" className="plain">Maintenance</Link>
        {paystackTestMode() && <Link href="/admin/feedback" className="plain">Beta feedback</Link>}</div>
      <OrganizerReview/>
    </PageAccess>
  </WorkspacePage>;
}
