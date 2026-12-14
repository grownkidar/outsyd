import { PageAccess } from '../page-access';
import { WorkspacePage } from '../workspace-page';
import { SettingsPage } from './settings-page';

export default function Settings() {
  return <WorkspacePage page="profile" title="Settings" backHref="/profile" backLabel="Profile">
    <PageAccess page="profile"><SettingsPage/></PageAccess>
  </WorkspacePage>;
}
