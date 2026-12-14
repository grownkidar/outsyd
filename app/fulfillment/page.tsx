import { PageAccess } from '../page-access';
import { WorkspacePage } from '../workspace-page';
import { Fulfillment } from './shipments';

export default function FulfillmentPage() {
  return <WorkspacePage page="profile" title="Collectible fulfillment" backHref="/settings" backLabel="Settings">
    <PageAccess page="profile"><Fulfillment/></PageAccess>
  </WorkspacePage>;
}
