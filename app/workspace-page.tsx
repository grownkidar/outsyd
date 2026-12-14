import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { DesktopRail } from './desktop-rail';
import { MobileNavigation, type MobileTab } from './mobile-navigation';

export function WorkspacePage({page,title,backHref = '/',backLabel = 'Home',variant,children}: {
  page: MobileTab; title: string; backHref?: string; backLabel?: string; variant?: 'transfer'; children: React.ReactNode;
}) {
  const showBack = backHref !== '/' || (page !== 'tickets' && page !== 'saved' && page !== 'profile');
  return <>
    {showBack && <header className="profile-header workspace-header wrap" data-variant={variant}>
      <Link href={backHref} className="plain" prefetch={backHref === '/' ? true : null}
        scroll={backHref !== '/'} aria-label={variant ? backLabel : undefined}><ArrowLeft size={19} aria-hidden="true"/> {!variant && backLabel}</Link>
      {variant && <h1>{title}</h1>}
    </header>}
    <div className="desktop-shell wrap" data-workspace-root={!showBack}>
      <DesktopRail current={page}/>
      <main className="profile-page workspace-main" data-variant={variant}>
        {!variant && <h1>{title}</h1>}
        {children}
      </main>
    </div>
    <MobileNavigation current={page}/>
  </>;
}
