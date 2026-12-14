'use client';

import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useAccount } from './account';
import { AuthEntry, accessContext, type PrivatePage } from './auth-entry';
import { PageSkeleton } from './page-skeleton';

const desktopQuery = '(min-width: 701px)';
function subscribe(callback: () => void) {
  const query = window.matchMedia(desktopQuery);
  query.addEventListener('change',callback);
  return () => query.removeEventListener('change',callback);
}

export function PageAccess({page,desktopOnly = false,returnQuery,returnPath,children}: {
  page: PrivatePage; desktopOnly?: boolean; returnQuery?: string; returnPath?:string; children: ReactNode;
}) {
  const desktop = useSyncExternalStore(subscribe,() => window.matchMedia(desktopQuery).matches,() => true);
  const { ready, signedIn } = useAccount();
  const [dismissed,setDismissed] = useState(false);
  const [opened,setOpened] = useState(false);
  const canView = (desktopOnly && !desktop) || signedIn;
  useEffect(() => {
    if (ready && desktop && !canView && !dismissed) setOpened(true);
  },[ready,desktop,canView,dismissed]);

  return <>
    {canView && children}
    {!canView && !ready && <PageSkeleton variant={page}/>}
    {!canView && ready && <div className="profile-panel stack">
      <p>{accessContext[page]}</p>
      <button type="button" className="button primary" onClick={() => { setDismissed(false); setOpened(true); }}>
        {desktop ? 'Create account' : 'Sign in'}
      </button>
    </div>}
    {opened && <AuthEntry mode={desktop ? 'sign-up' : 'sign-in'} destination={page}
      context={accessContext[page]} returnQuery={returnQuery} returnTo={returnPath} close={() => {
        setDismissed(true);
        setOpened(false);
      }}/>}
  </>;
}
