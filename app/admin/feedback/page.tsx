import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import { paystackTestMode } from '@/lib/server/mode';
import { PageAccess } from '../../page-access';
import { WorkspacePage } from '../../workspace-page';
import { FeedbackInbox } from './feedback-inbox';

export const metadata:Metadata = {title:'Beta feedback | Outsyd',robots:{index:false,follow:false}};

export default async function Page() {
  await connection();
  if (!paystackTestMode()) notFound();
  return <WorkspacePage page="profile" title="Beta feedback" backHref="/admin/promoters" backLabel="Promoter management">
    <PageAccess page="promoters" returnPath="/admin/feedback"><FeedbackInbox/></PageAccess>
  </WorkspacePage>;
}
