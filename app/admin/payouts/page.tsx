import type { Metadata } from 'next';
import { PageAccess } from '../../page-access';
import { WorkspacePage } from '../../workspace-page';
import { PayoutReviewQueue } from './review-queue';

export const metadata:Metadata = {title:'Finance review | Outsyd',robots:{index:false,follow:false}};

export default function Page() {
  return <WorkspacePage page="profile" title="Finance review" backHref="/promoters" backLabel="Outsyd Pro">
    <PageAccess page="promoters" returnPath="/admin/payouts"><PayoutReviewQueue/></PageAccess>
  </WorkspacePage>;
}
