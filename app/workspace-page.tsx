import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { appHomePath } from '@/lib/browser-landing';
import { DesktopRail } from './desktop-rail';
import { MobileNavigation, type MobileTab } from './mobile-navigation';

export function WorkspacePage({page,title,backHref = appHomePath,backLabel = 'Home',variant,children}: {
  page: MobileTab; title: string; backHref?: string; backLabel?: string; variant?: 'transfer'; children: React.ReactNode;
}) {
  const showBack = backHref !== appHomePath || (page !== 'tickets' && page !== 'saved' && page !== 'profile');
  return <>
    {showBack && <header className="profile-header workspace-header wrap" data-variant={variant}>
      <Link href={backHref} className="plain" prefetch={backHref === appHomePath ? true : null}
        scroll={backHref !== appHomePath} aria-label={variant ? backLabel : undefined}><ArrowLeft size={19} aria-hidden="true"/> {!variant && backLabel}</Link>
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
