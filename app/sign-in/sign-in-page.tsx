'use client';

import { AuthEntry } from '../auth-entry';

export function SignInPage({returnTo}: {returnTo:string}) {
  return <main className="entry-page sign-in-entry">
    <div className="entry-header">
      <div className="wordmark"><img src="/assets/outsyd-mark.svg" alt="Outsyd" width="156" height="36"/></div>
    </div>
    <div className="entry-content">
      <AuthEntry inline returnTo={returnTo} context="We’ll email you a six-digit code."/>
    </div>
  </main>;
}
