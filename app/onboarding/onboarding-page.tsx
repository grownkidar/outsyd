'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { usePrivy } from '@privy-io/react-auth';
import { emptyProfile,profileComplete,type Profile } from '@/lib/profile';
import { hasPrivy,useAccount } from '../account';
import { PageAccess } from '../page-access';
import { PageSkeleton } from '../page-skeleton';
import { ProfileDetailsForm } from '../profile/profile-details-form';
import { withReturnPath } from '../return-path';
import { ThemeToggle } from '../theme';

export function OnboardingPage({returnTo,beta}: {returnTo:string;beta:boolean}) {
  const {ready,signedIn} = useAccount();
  const router = useRouter();
  useEffect(() => {
    if (hasPrivy && ready && !signedIn) router.replace(withReturnPath('/sign-in',returnTo));
  },[ready,signedIn,router,returnTo]);
  return <main className="entry-page onboarding-page">
    <div className="entry-header">
      <div className="wordmark workspace-wordmark">
        <img src="/assets/outsyd-mark.svg" alt="Outsyd" width="156" height="36"/>
        {beta && <span className="workspace-beta-label desktop-beta-label">Beta</span>}
      </div>
      <ThemeToggle/>
    </div>
    <div className="entry-content onboarding-content">
      <PageAccess page="profile">
        <h1>Set up your profile</h1>
        <OnboardingForm returnTo={returnTo}/>
      </PageAccess>
    </div>
  </main>;
}

function OnboardingForm({returnTo}: {returnTo:string}) {
  const {profile,profileLoading,profileError,api,updateProfile,retryProfile} = useAccount();
  const {logout} = usePrivy();
  const router = useRouter();
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  useEffect(() => {
    if (profileComplete(profile)) router.replace(returnTo);
  },[profile,returnTo,router]);
  if (profileLoading || profileComplete(profile)) return <PageSkeleton variant="profile"/>;

  async function save(value: Profile) {
    setBusy(true);
    setError('');
    try {
      const result = await api<{profile:Profile}>('/api/profile',{
        method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(value),
      });
      updateProfile(result.profile);
      router.replace(returnTo);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not save your profile.');
    } finally { setBusy(false); }
  }

  return <div className="profile-panel stack">
    <p>Complete your personal details to continue. Event interests are optional.</p>
    {profileError ? <><p role="alert" className="danger">{profileError}</p>
      <button className="button secondary" type="button" onClick={retryProfile}>Try again</button></>
      : <ProfileDetailsForm initial={profile ?? emptyProfile} onSave={save} busy={busy} submitLabel="Continue to Outsyd"/>}
    {error && <p role="alert" className="danger">{error}</p>}
    <button type="button" className="plain" disabled={busy} onClick={async () => {
      try { await logout(); router.replace('/sign-in'); }
      catch { setError('Could not sign out. Try again.'); }
    }}>Sign out</button>
  </div>;
}
