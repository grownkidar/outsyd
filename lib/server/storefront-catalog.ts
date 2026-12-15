import 'server-only';
import { unstable_cache } from 'next/cache';
import { demoEvents } from '@/lib/catalog';
import { testEvent } from '@/lib/test-event';
import { catalog,catalogueEvents,db,ongoingEventRows,publishedEvent,required } from './db';
import { checkoutAvailability,hasHostedDatabase,localTestingEnabled,paystackTestMode } from './mode';

export const storefrontCatalogTag = 'outsyd-event-catalog-rows';
const cachedCatalog = unstable_cache(async (_projectUrl:string,test:boolean) => catalog(test),[storefrontCatalogTag],{revalidate:20,tags:[storefrontCatalogTag]});
const cachedEvent = unstable_cache(async (_projectUrl:string,slug:string,test:boolean) => publishedEvent(slug,test),['outsyd-event-detail-row'],{revalidate:20});
const cachedOngoing = unstable_cache(async (_projectUrl:string,test:boolean) => {
  const events = await catalogueEvents(await ongoingEventRows(new Date().toISOString(),test));
  if (!events.length) return [];
  const {data,error} = await db().rpc('outsyd_events_with_ticket_availability',{p_events:events.map(({id})=>id)});
  if (error) return events.map(event=>({...event,hasAvailableTickets:false}));
  const available = new Set(data.map(({event_id}:{event_id:string})=>event_id));
  return events.map(event=>({...event,hasAvailableTickets:available.has(event.id)}));
},['outsyd-ongoing-events'],{revalidate:15,tags:[storefrontCatalogTag]});

export async function ongoingEvents() {
  return hasHostedDatabase() ? cachedOngoing(required('SUPABASE_URL'),paystackTestMode()).catch(()=>[]) : [];
}

export function localCatalogPreview() {
  return process.env.OUTSYD_LOCAL_TESTING==='1' && !process.env.PAYSTACK_SECRET_KEY?.trim().startsWith('sk_live_')
    && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/?$/.test(process.env.APP_URL || 'http://localhost');
}

function sampleCatalog() {
  return localTestingEnabled() ? [testEvent,...demoEvents] : demoEvents;
}

export async function storefrontCatalog() {
  const live = hasHostedDatabase();
  const sandbox = localTestingEnabled();
  const test = paystackTestMode();
  const allowTestFeatured = !live || test || localCatalogPreview();
  const events = live ? await cachedCatalog(required('SUPABASE_URL'),test).then(catalogueEvents).catch(()=>null) : sampleCatalog();
  const upcoming = events?.filter(item=>Date.parse(item.starts_at)>Date.now()) ?? [];
  if (!live || !upcoming.length) return {events:upcoming,demo:!live,sandbox,allowTestFeatured,unavailable:events===null};
  const {data,error} = await db().rpc('outsyd_events_with_ticket_availability',{p_events:upcoming.map(item=>item.id)});
  if (error) return {events:upcoming.map(item=>({...item,featurePriority:0})),demo:false,sandbox,allowTestFeatured,unavailable:false};
  const available = new Set((data ?? []).map((row:{event_id:string})=>row.event_id));
  return {events:upcoming.map(item=>({...item,hasAvailableTickets:available.has(item.id)})),
    demo:false,sandbox,allowTestFeatured,unavailable:false};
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
