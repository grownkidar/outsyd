import { cache } from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { appHomePath } from '@/lib/browser-landing';
import { eventBackHref,eventDate,eventHref,eventLocationLabel,eventSlugPattern } from '@/lib/catalog';
import { storefrontEvent } from '@/lib/server/storefront-catalog';
import { EventDetail } from './event-detail';

export const dynamic = 'force-dynamic';
const lookup = cache(async (slug:string,fromStorefront:boolean)=>storefrontEvent(slug,fromStorefront).catch(()=>null));
type PageProps = {params:Promise<{slug:string}>;searchParams:Promise<{tier?:string|string[];quantity?:string|string[];from?:string|string[]}>};

function shareOrigin() {
  for (const value of [process.env.APP_URL,process.env.URL]) {
    if (!value) continue;
    try {
      const url = new URL(value);
      if ((url.protocol==='https:' || url.protocol==='http:') && !url.username && !url.password) return url.origin;
    } catch { /* Try the hosting provider's public URL. */ }
  }
}

export async function generateMetadata({params,searchParams}:PageProps):Promise<Metadata> {
  const [{slug},{from}] = await Promise.all([params,searchParams]);
  const result = eventSlugPattern.test(slug) ? await lookup(slug,typeof from === 'string' && Boolean(from)) : null;
  const event = result?.event;
  if (!event) return {title:'About Event | Outsyd',robots:{index:false}};
  const origin = shareOrigin();
  const url = origin ? new URL(eventHref(event.slug),origin).href : undefined;
  const date = Number.isFinite(Date.parse(event.starts_at)) ? eventDate(event.starts_at) : '';
  const location = eventLocationLabel(event.venue,event.city);
  const summary = [[date,location].filter(Boolean).join(' · '),event.description.replace(/\s+/g,' ').trim()].filter(Boolean).join('. ');
  const description = summary.length>185 ? summary.slice(0,182).trimEnd()+'…' : summary;
  const title = event.title+' | Outsyd';
  let images: {url:string;alt:string}[]|undefined;
  if (origin) {
    const fallback = new URL('/assets/hero.jpg',origin);
    let cover = fallback;
    try {
      const candidate = new URL(event.image_url,origin);
      if (event.image_url && (candidate.protocol==='https:' || candidate.protocol==='http:') && !candidate.username && !candidate.password) cover = candidate;
    } catch { /* Use the public Outsyd cover for older malformed listings. */ }
    images = [{url:cover.href,alt:event.title}];
  }
  return {
    title,description,alternates:url ? {canonical:url} : undefined,
    robots:event.is_test || event.sandbox || event.preview_only ? {index:false} : undefined,
    openGraph:{type:'website',siteName:'Outsyd',title:event.title,description,url,images},
    twitter:{card:'summary_large_image',title:event.title,description,images},
  };
}

export default async function EventPage({params,searchParams}:PageProps) {
  const [{slug},{tier,quantity,from}] = await Promise.all([params,searchParams]);
  if (!eventSlugPattern.test(slug)) notFound();
  const origin = typeof from === 'string' ? from : undefined;
  const backHref = eventBackHref(origin);
  const result = await lookup(slug,Boolean(origin));
  if (!result) return <main className="wrap event-unavailable stack">
    <h1>Event temporarily unavailable</h1>
    <Link href={backHref} className="plain">Return to {backHref.startsWith('/tickets') ? 'My tickets' : backHref === appHomePath ? 'Home' : 'Discover'}</Link>
  </main>;
  if (!result.event) notFound();
  const startsAt = Date.parse(result.event.starts_at);
  const pricingAt = Date.now();
  return <EventDetail event={result.event} availability={result.availability} demo={result.demo} backHref={backHref}
    pricingAt={pricingAt} salesOpen={!result.event.preview_only && startsAt > pricingAt} initialTier={typeof tier === 'string' ? tier : undefined}
    initialQuantity={typeof quantity === 'string' && /^([1-9]|10)$/.test(quantity) ? Number(quantity) : 1}/>;
}
