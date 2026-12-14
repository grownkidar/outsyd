'use client';

import Link from 'next/link';
import { BookOpen,ChevronRight,MessageCircle } from 'lucide-react';
import { useAccount } from './account';

const links = [
  {label:'Docs',href:'/docs',Icon:BookOpen},
  {label:'Contact Support',href:'/contact-support',Icon:MessageCircle},
] as const;

export function DesktopSupportFooter() {
  const {signedIn} = useAccount();
  if (!signedIn) return null;
  return <footer className="desktop-support-footer">
    <nav className="wrap" aria-label="Outsyd resources">{links.map(({label,href})=><Link key={href} href={href}>{label}</Link>)}</nav>
  </footer>;
}

export function ProfileSupportLinks() {
  return <div className="profile-mobile-support">
    {links.map(({label,href,Icon})=><Link className="settings-row" key={href} href={href+'?from=profile'}>
      <span><Icon size={18} aria-hidden="true"/>{label}</span><ChevronRight size={17} aria-hidden="true"/>
    </Link>)}
  </div>;
}
