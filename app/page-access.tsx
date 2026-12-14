'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { useAccount } from './account';
import { AuthEntry, accessContext, type PrivatePage } from './auth-entry';
import { PageSkeleton } from './page-skeleton';
import { useMobileLayout,usePortraitBlocked } from './mobile-screen';

export function PageAccess({page,desktopOnly = false,returnQuery,returnPath,children}: {
  page: PrivatePage; desktopOnly?: boolean; returnQuery?: string; returnPath?:string; children: ReactNode;
}) {
  const desktop = !useMobileLayout();
  const portraitBlocked = usePortraitBlocked();
  const { ready, signedIn } = useAccount();
  const [dismissed,setDismissed] = useState(false);
  const [opened,setOpened] = useState(false);
  const canView = (desktopOnly && !desktop) || signedIn;
  useEffect(() => {
    if (ready && desktop && !canView && !dismissed && !portraitBlocked) setOpened(true);
  },[ready,desktop,canView,dismissed,portraitBlocked]);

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
