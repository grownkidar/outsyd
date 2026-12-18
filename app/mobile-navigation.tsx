'use client';

import Link from 'next/link';
import { appHomePath } from '@/lib/browser-landing';
import { discoverHref } from '@/lib/catalog';
import { useActivity } from './activity';
import { useAccount } from './account';
import { Avatar } from './avatar';
import { OutsydNavigationIcon } from './outsyd-navigation-icon';

export type MobileTab = 'home' | 'discover' | 'tickets' | 'saved' | 'profile';

const tabs = [
  ['home', 'Home', appHomePath],
  ['discover', 'Discover', discoverHref()],
  ['tickets', 'Tickets', '/tickets'],
  ['saved', 'Saved', '/saved'],
  ['profile', 'Profile', '/profile'],
] as const;

export function MobileNavigation({ current, browse }: { current: MobileTab; browse?: (page:'home'|'discover') => void }) {
  const {pending} = useActivity();
  const {profile} = useAccount();
  return <nav className="mobile-tabs" aria-label="Mobile navigation">
    {tabs.map(([tab, label, href]) => {
      const showDot = tab === 'tickets' && pending > 0;
      const content = <><span className="mobile-tab-icon">{tab === 'profile' ? <Avatar profile={profile} size={26}/>
        : <OutsydNavigationIcon name={tab} size={26}/>}
        {showDot && <i className="status-dot" aria-hidden="true"/>}</span><span>{label}</span></>;
      const active = current === tab ? 'page' : undefined;
      return <Link href={href} key={tab} className="mobile-tab" aria-current={active} prefetch={tab === 'home' ? true : null}
        data-tour-item={tab}
        scroll={tab !== 'home'} aria-label={showDot ? `Tickets, ${pending} pending collectible offers` : undefined} onClick={(event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        if (browse && (tab === 'home' || tab === 'discover')) {
          event.preventDefault();
          browse(tab);
        } else if (tab === 'home') {
          window.scrollTo({top:0,behavior:'instant'});
        }
      }}>{content}</Link>;
    })}
  </nav>;
}
