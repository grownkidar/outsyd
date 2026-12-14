import { PageSkeleton } from '../page-skeleton';
import { WorkspacePage } from '../workspace-page';

export default function Loading() {
  return <WorkspacePage page="saved" title="Saved events"><PageSkeleton variant="saved"/></WorkspacePage>;
}
