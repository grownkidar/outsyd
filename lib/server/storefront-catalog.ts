import 'server-only';
import { unstable_cache } from 'next/cache';
import { demoEvents } from '@/lib/catalog';
import { testEvent } from '@/lib/test-event';
import { catalog,catalogueEvents,publishedEvent,required } from './db';
import { checkoutAvailability,hasHostedDatabase,localTestingEnabled,paystackTestMode } from './mode';

const cachedCatalog = unstable_cache(async (_projectUrl:string,test:boolean) => catalog(test),['outsyd-event-catalog-rows'],{revalidate:20});
const cachedEvent = unstable_cache(async (_projectUrl:string,slug:string,test:boolean) => publishedEvent(slug,test),['outsyd-event-detail-row'],{revalidate:20});

function sampleCatalog() {
  return localTestingEnabled() ? [testEvent,...demoEvents] : demoEvents;
}

export async function storefrontCatalog() {
  const live = hasHostedDatabase();
  const sandbox = localTestingEnabled();
  const events = live ? await cachedCatalog(required('SUPABASE_URL'),paystackTestMode()).then(catalogueEvents).catch(()=>null) : sampleCatalog();
  return {events:events?.filter((item)=>!live || Date.parse(item.starts_at)>Date.now()) ?? [],demo:!live,sandbox,unavailable:events === null};
}

export async function storefrontEvent(slug:string,fromStorefront=false) {
  const live = hasHostedDatabase();
  if (!live) return {event:sampleCatalog().find((item)=>item.slug === slug) ?? null,demo:true,availability:checkoutAvailability()};
  const projectUrl = required('SUPABASE_URL');
  const test = paystackTestMode();
  const upcoming = fromStorefront ? await cachedCatalog(projectUrl,test).catch(()=>null) : null;
  const event = upcoming?.find((item)=>item.slug === slug) ?? await cachedEvent(projectUrl,slug,test);
  return {event:event ? (await catalogueEvents([event]))[0] ?? null : null,demo:!live,availability:checkoutAvailability()};
}
