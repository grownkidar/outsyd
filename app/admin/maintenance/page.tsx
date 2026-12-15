import type { Metadata } from 'next';
import { PageAccess } from '../../page-access';
import { WorkspacePage } from '../../workspace-page';
import { MaintenanceControls } from './maintenance-controls';

export const metadata:Metadata = {title:'Maintenance | Outsyd',robots:{index:false,follow:false}};

export default function Page() {
  return <WorkspacePage page="profile" title="Maintenance" backHref="/admin/promoters" backLabel="Promoter management">
    <PageAccess page="promoters" returnPath="/admin/maintenance"><MaintenanceControls/></PageAccess>
  </WorkspacePage>;
}
