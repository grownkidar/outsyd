import type { Metadata } from 'next';
import { PageAccess } from '../../page-access';
import { WorkspacePage } from '../../workspace-page';
import { TicketMonitor } from './ticket-monitor';

export const metadata:Metadata = {title:'Ticket activity | Outsyd',robots:{index:false,follow:false}};

export default function Page() {
  return <WorkspacePage page="profile" title="Ticket activity" backHref="/admin/promoters" backLabel="Promoter management">
    <PageAccess page="promoters" returnPath="/admin/ticket-monitor"><TicketMonitor/></PageAccess>
  </WorkspacePage>;
}
