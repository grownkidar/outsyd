import type { Metadata } from 'next';
import { PageAccess } from '../../page-access';
import { WorkspacePage } from '../../workspace-page';
import { FeaturedEvents } from './featured-events';

export const metadata:Metadata = {title:'Featured Events | Outsyd',robots:{index:false,follow:false}};

export default function Page() {
  return <WorkspacePage page="profile" title="Featured Events" backHref="/admin/promoters" backLabel="Promoter management">
    <PageAccess page="promoters" returnPath="/admin/featured-events"><FeaturedEvents/></PageAccess>
  </WorkspacePage>;
}
