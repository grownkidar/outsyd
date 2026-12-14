import type { Metadata } from 'next';
import { WorkspacePage } from '../../workspace-page';
import { PageAccess } from '../../page-access';
import { OrganizerReview } from './organizer-review';

export const metadata:Metadata = {title:'Promoter management | Outsyd',robots:{index:false,follow:false}};

export default function Page() {
  return <WorkspacePage page="profile" title="Promoter management" backHref="/promoters" backLabel="Outsyd Pro">
    <PageAccess page="promoters" returnPath="/admin/promoters"><OrganizerReview/></PageAccess>
  </WorkspacePage>;
}
