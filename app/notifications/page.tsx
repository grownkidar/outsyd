import { PageAccess } from '../page-access';
import { WorkspacePage } from '../workspace-page';
import { NotificationList } from './notification-list';

export default function Notifications() {
  return <WorkspacePage page="home" title="Notifications"><PageAccess page="profile">
    <NotificationList/>
  </PageAccess></WorkspacePage>;
}
