'use client';

import { AuthEntry } from '../auth-entry';

export function SignInPage({returnTo,beta}: {returnTo:string;beta:boolean}) {
  return <main className="entry-page sign-in-entry">
    <div className="entry-header">
      <div className="wordmark workspace-wordmark">
        <img src="/assets/outsyd-mark.svg" alt="Outsyd" width="156" height="36"/>
        {beta && <span className="workspace-beta-label">Beta</span>}
      </div>
    </div>
    <div className="entry-content">
      <AuthEntry inline returnTo={returnTo} context="We’ll email you a six-digit code."/>
    </div>
  </main>;
}
