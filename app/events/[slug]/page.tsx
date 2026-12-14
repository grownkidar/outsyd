import { cache } from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { eventBackHref,eventSlugPattern } from '@/lib/catalog';
import { storefrontEvent } from '@/lib/server/storefront-catalog';
import { EventDetail } from './event-detail';

export const dynamic = 'force-dynamic';
const lookup = cache(async (slug:string,fromStorefront:boolean)=>storefrontEvent(slug,fromStorefront).catch(()=>null));
type PageProps = {params:Promise<{slug:string}>;searchParams:Promise<{tier?:string|string[];quantity?:string|string[];from?:string|string[]}>};

export async function generateMetadata({params,searchParams}:PageProps):Promise<Metadata> {
  const [{slug},{from}] = await Promise.all([params,searchParams]);
  const result = eventSlugPattern.test(slug) ? await lookup(slug,typeof from === 'string' && Boolean(from)) : null;
  return {title:result?.event ? result.event.title+' | Outsyd' : 'About Event | Outsyd'};
}

export default async function EventPage({params,searchParams}:PageProps) {
  const [{slug},{tier,quantity,from}] = await Promise.all([params,searchParams]);
  if (!eventSlugPattern.test(slug)) notFound();
  const origin = typeof from === 'string' ? from : undefined;
  const backHref = eventBackHref(origin);
  const result = await lookup(slug,Boolean(origin));
  if (!result) return <main className="wrap event-unavailable stack">
    <h1>Event temporarily unavailable</h1>
    <Link href={backHref} className="plain">Return to {backHref === '/' ? 'Home' : 'Discover'}</Link>
  </main>;
  if (!result.event) notFound();
  const startsAt = Date.parse(result.event.starts_at);
  return <EventDetail event={result.event} availability={result.availability} demo={result.demo} backHref={backHref}
    salesOpen={startsAt > Date.now()} initialTier={typeof tier === 'string' ? tier : undefined}
    initialQuantity={typeof quantity === 'string' && /^([1-9]|10)$/.test(quantity) ? Number(quantity) : 1}/>;
}
