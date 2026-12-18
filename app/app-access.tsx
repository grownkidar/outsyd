'use client';

import { useEffect, type ReactNode } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { isBrowserLanding } from '@/lib/browser-landing';
import { profileComplete } from '@/lib/profile';
import { useAccount } from './account';
import { useActivity } from './activity';
import { PageSkeleton } from './page-skeleton';
import { withReturnPath } from './return-path';
import { useMobileLayout,usePortraitBlocked } from './mobile-screen';

export function AppAccess({children}: {children:ReactNode}) {
  const pathname = usePathname();
  const router = useRouter();
  const mobile = useMobileLayout();
  const portraitBlocked = usePortraitBlocked();
  const {ready,signedIn,profile,profileLoading,profileError} = useAccount();
  const {deactivated} = useActivity();
  const publicLanding = isBrowserLanding(pathname);
  const signInPage = pathname === '/sign-in';
  const onboardingPage = pathname === '/onboarding';
  const needsMobileSignIn = !publicLanding && ready && mobile && !signInPage && !signedIn;
  const needsSettings = !publicLanding && signedIn && deactivated && pathname !== '/settings';
  const needsSetup = !publicLanding && signedIn && !deactivated && !profileLoading && !profileError && !profileComplete(profile) && !onboardingPage && !signInPage;

  useEffect(() => {
    if (!ready || portraitBlocked) return;
    const current = window.location.pathname + window.location.search;
    if (needsMobileSignIn) router.replace(withReturnPath('/sign-in',current));
    else if (needsSettings) router.replace('/settings');
    else if (needsSetup) router.replace(withReturnPath('/onboarding',current));
  },[ready,portraitBlocked,needsMobileSignIn,needsSettings,needsSetup,router,pathname]);

  if (needsSettings || needsSetup) return <main className="wrap workspace-main" aria-busy="true">
    <h1>{needsSettings ? 'Settings' : 'Set up your profile'}</h1>
    <PageSkeleton variant="profile"/>
  </main>;
  return <>{children}</>;
}
