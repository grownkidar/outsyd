'use client';

import Link from 'next/link';
import { Bookmark, Compass, House, Megaphone, Ticket, UserRound } from 'lucide-react';
import { useState, type MouseEvent } from 'react';
import { useAccount } from './account';
import { Avatar } from './avatar';
import { AuthEntry, accessContext, type PrivatePage } from './auth-entry';
import type { MobileTab } from './mobile-navigation';

const links = [
  {id:'home',title:'Home',href:'/',Icon:House},
  {id:'discover',title:'Discover',href:'/?tab=discover',Icon:Compass},
  {id:'tickets',title:'My tickets',href:'/tickets',Icon:Ticket},
  {id:'saved',title:'Saved',href:'/saved',Icon:Bookmark},
  {id:'promoters',title:'Promoters',href:'/promoters',Icon:Megaphone},
  {id:'profile',title:'Profile',href:'/profile',Icon:UserRound},
] as const;

export function DesktopRail({current,browse,pending=false}: {current:MobileTab|'promoters'; browse?: (page:'home'|'discover') => void;pending?:boolean}) {
  const { signedIn,profile } = useAccount();
  const firstName = profile?.fullName.trim().split(/\s+/,1)[0];
  const [prompt,setPrompt] = useState<PrivatePage|'discover'|null>(null);

  function navigate(event: MouseEvent<HTMLAnchorElement>, tab: MobileTab|'promoters') {
    if (tab !== 'home' && !signedIn) {
      event.preventDefault();
      setPrompt(tab);
      return;
    }
    if (tab === 'home' || tab === 'discover') {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      if (browse) {
        event.preventDefault();
        browse(tab);
      } else if (tab === 'home') {
        window.scrollTo({top:0,behavior:'instant'});
      }
    }
  }

  return <>
    <nav className="desktop-rail" aria-label="Browse Outsyd" inert={pending}>
      {links.map(({id,title,href,Icon}) => <Link href={href} key={id} aria-current={current === id ? 'page' : undefined}
        prefetch={id === 'home' ? true : null} scroll={id !== 'home'}
        aria-label={id === 'profile' && signedIn && firstName ? `Profile for ${firstName}` : undefined}
        onClick={(event) => navigate(event,id)}>
        {id === 'profile' && signedIn ? <Avatar profile={profile} size={24}/> : <Icon size={19} aria-hidden="true"/>}
        <span>{id === 'profile' && signedIn ? firstName || title : title}</span>
      </Link>)}
    </nav>
    {prompt === 'discover' ? <AuthEntry key={prompt} mode="sign-in" returnTo="/?tab=discover"
      context="Sign in to discover events." close={()=>setPrompt(null)}/>
      : prompt && <AuthEntry key={prompt} mode="sign-up" destination={prompt} context={accessContext[prompt]} close={()=>setPrompt(null)}/>}
  </>;
}
