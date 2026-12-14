'use client';

import { AuthEntry } from '../auth-entry';
import { ThemeToggle } from '../theme';

export function SignInPage({returnTo}: {returnTo:string}) {
  return <main className="entry-page">
    <div className="entry-header">
      <div className="wordmark"><img src="/assets/outsyd-mark.svg" alt="Outsyd" width="156" height="36"/></div>
      <ThemeToggle/>
    </div>
    <div className="entry-content">
      <AuthEntry inline returnTo={returnTo} context="Sign in or create an account to open Outsyd."/>
    </div>
  </main>;
}
