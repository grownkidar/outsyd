import { redirect } from 'next/navigation';
import { cookies } from 'next/headers';
import { storefrontCatalog } from '@/lib/server/storefront-catalog';
import { eventHref,eventSlugPattern } from '@/lib/catalog';
import { ticketId } from '@/lib/ticket-view';
import { homeSessionCookie } from '@/lib/home-session';
import { Storefront } from './storefront';

export default async function Home({searchParams}: {searchParams:Promise<{reference?:string|string[]; tab?:string|string[]; event?:string|string[]; profile?:string|string[]; tier?:string|string[]}>}) {
  const {reference,tab,event,profile,tier} = await searchParams;
  if (typeof reference === 'string' && reference.startsWith('outsyd-') && ticketId.test(reference.slice(7))) {
    redirect('/tickets?reference='+encodeURIComponent(reference));
  }
  if (typeof event === 'string' && eventSlugPattern.test(event)) {
    redirect(eventHref(event,typeof tier === 'string' ? tier : undefined));
  }
  if (tab === 'tickets' || tab === 'saved') redirect('/'+tab);
  const sessionHint = (await cookies()).get(homeSessionCookie)?.value === '1';
  return <Storefront catalog={storefrontCatalog()} promptForProfile={profile==='1'} initialMemberLayout={sessionHint}/>;
}
