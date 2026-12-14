'use client';

import { useEffect, useSyncExternalStore, type ReactNode } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { profileComplete } from '@/lib/profile';
import { useAccount } from './account';
import { useActivity } from './activity';
import { PageSkeleton } from './page-skeleton';
import { withReturnPath } from './return-path';

const mobileQuery = '(max-width: 700px)';
function subscribe(callback: () => void) {
  const query = window.matchMedia(mobileQuery);
  query.addEventListener('change',callback);
  return () => query.removeEventListener('change',callback);
}

export function AppAccess({children}: {children:ReactNode}) {
  const pathname = usePathname();
  const router = useRouter();
  const mobile = useSyncExternalStore(subscribe,() => window.matchMedia(mobileQuery).matches,() => false);
  const {ready,signedIn,profile,profileLoading,profileError} = useAccount();
  const {deactivated} = useActivity();
  const signInPage = pathname === '/sign-in';
  const onboardingPage = pathname === '/onboarding';
  const needsMobileSignIn = ready && mobile && !signInPage && !signedIn;
  const needsSettings = signedIn && deactivated && pathname !== '/settings';
  const needsSetup = signedIn && !deactivated && !profileLoading && !profileError && !profileComplete(profile) && !onboardingPage && !signInPage;

  useEffect(() => {
    if (!ready) return;
    const current = window.location.pathname + window.location.search;
    if (needsMobileSignIn) router.replace(withReturnPath('/sign-in',current));
    else if (needsSettings) router.replace('/settings');
    else if (needsSetup) router.replace(withReturnPath('/onboarding',current));
  },[ready,needsMobileSignIn,needsSettings,needsSetup,router,pathname]);

  if (needsSettings || needsSetup) return <main className="wrap workspace-main" aria-busy="true">
    <h1>{needsSettings ? 'Settings' : 'Set up your profile'}</h1>
    <PageSkeleton variant="profile"/>
  </main>;
  return <>{children}</>;
}
