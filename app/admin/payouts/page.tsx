import type { Metadata } from 'next';
import { PageAccess } from '../../page-access';
import { WorkspacePage } from '../../workspace-page';
import { PayoutReviewQueue } from './review-queue';
import { paystackTestMode } from '@/lib/server/mode';

export const metadata:Metadata = {title:'Finance review | Outsyd',robots:{index:false,follow:false}};
export const dynamic = 'force-dynamic';

export default function Page() {
  return <WorkspacePage page="profile" title="Finance review" backHref="/promoters" backLabel="Outsyd Pro">
    <PageAccess page="promoters" returnPath="/admin/payouts"><PayoutReviewQueue live={!paystackTestMode()}/></PageAccess>
  </WorkspacePage>;
}
