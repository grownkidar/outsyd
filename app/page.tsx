import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { appHomePath } from '@/lib/browser-landing';
import { eventHref,eventSlugPattern } from '@/lib/catalog';
import { ticketPaymentReference } from '@/lib/ticket-view';
import { paystackTestMode } from '@/lib/server/mode';
import { BrowserLanding } from './browser-landing/landing';

export const dynamic = 'force-dynamic';

export function generateMetadata(): Metadata {
  return { title: paystackTestMode() ? 'Outsyd Beta | Find your next event' : 'Outsyd | Find your next event' };
}

export default async function LandingPage({searchParams}: {searchParams:Promise<Record<string,string|string[]|undefined>>}) {
  const params = await searchParams;
  const {reference,tab,event,profile,tier} = params;
  if (typeof reference === 'string' && ticketPaymentReference.test(reference)) {
    redirect('/tickets?reference='+encodeURIComponent(reference));
  }
  if (typeof event === 'string' && eventSlugPattern.test(event)) {
    redirect(eventHref(event,typeof tier === 'string' ? tier : undefined));
  }
  if (tab === 'tickets' || tab === 'saved') redirect('/'+tab);
  if (tab === 'discover' || tab === 'home' || profile === '1') {
    const query = new URLSearchParams();
    for (const [key,value] of Object.entries(params)) {
      if (typeof value === 'string') query.set(key,value);
    }
    redirect(appHomePath+'?'+query.toString());
  }
  return <BrowserLanding beta={paystackTestMode()}/>;
}
