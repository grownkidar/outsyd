'use client';

import { BookOpen,ChevronRight,MessageCircle } from 'lucide-react';
import { usePathname } from 'next/navigation';
import { isBrowserLanding } from '@/lib/browser-landing';
import { useAccount } from './account';
import { supportEmailHref } from '@/lib/help';
import { DocsBrowserLink } from './docs-browser';

export function DesktopSupportFooter() {
  const {signedIn} = useAccount();
  const pathname = usePathname();
  if (!signedIn || isBrowserLanding(pathname)) return null;
  return <footer className="desktop-support-footer">
    <nav className="wrap" aria-label="Outsyd resources">
      <DocsBrowserLink>Docs</DocsBrowserLink>
      <a href={supportEmailHref}>Contact Support</a>
    </nav>
  </footer>;
}

export function ProfileSupportLinks() {
  return <>
    <DocsBrowserLink className="settings-row">
      <span><BookOpen size={18} aria-hidden="true"/>Docs</span><ChevronRight size={17} aria-hidden="true"/>
    </DocsBrowserLink>
    <a className="settings-row" href={supportEmailHref}>
      <span><MessageCircle size={18} aria-hidden="true"/>Contact Support</span><ChevronRight size={17} aria-hidden="true"/>
    </a>
  </>;
}
