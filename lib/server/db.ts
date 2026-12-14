import 'server-only';
import { createClient } from '@supabase/supabase-js';
import type { Event,Tier } from '@/lib/catalog';
import { paystackTestMode } from './mode';

export function required(name: string) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error('Missing server configuration: ' + name);
  return value;
}

export function db() {
  return createClient(required('SUPABASE_URL'), required('SUPABASE_SECRET_KEY'), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export type Order = {
  id: string;
  ticket_type_id: string;
  privy_did: string;
  wallet_address: string;
  method: 'card' | 'bank_transfer' | 'eth' | 'grant';
  price_kobo: number;
  quantity: number;
  eth_wei: string | null;
  chain_id: number;
  treasury_address: string | null;
  checkout_url: string | null;
  submitted_hash: string | null;
  payment_ref: string | null;
  status: 'pending' | 'paid' | 'payment_review';
  created_at: string;
  expires_at: string;
  paid_at: string | null;
};

function publishedEvents(test = paystackTestMode()) {
  return db().from('events')
    .select('id,slug,title,description,starts_at,ends_at,published_at,venue,city,category,image_url,featured,is_test,collections,max_tickets_per_user,rating,promoter_did,ticket_types(id,name,price_kobo,eth_wei,active)')
    .eq('published',true)
    .or('promoter_did.is.null,is_test.eq.'+test);
}

type EventRow = Omit<Event,'ticket_types'> & {promoter_did:string|null;ticket_types:(Tier & {active:boolean})[]};
type EventPromoter = {event_id:string;slug:string;name:string;verified:boolean;event_verified:boolean;premium:boolean;featured:boolean};

async function catalogueEvents(rows:EventRow[]):Promise<Event[]> {
  const ids = rows.filter(event=>event.promoter_did).map(event=>event.id);
  const links = new Map<string,EventPromoter>();
  if (ids.length) {
    const {data,error} = await db().rpc('outsyd_public_promoter_events',{p_events:ids});
    if (error) throw error;
    for (const item of data as EventPromoter[]) links.set(item.event_id,item);
  }
  return rows.map(({promoter_did,...event})=>{
    const item = links.get(event.id);
    const promoter = item ? {slug:item.slug,name:item.name,verified:item.verified,eventVerified:item.event_verified,premium:item.premium} : undefined;
    return {...event,promoter,featured:event.featured || Boolean(item?.featured),
      max_tickets_per_user:promoter_did && !item?.premium ? 1 : event.max_tickets_per_user,
      ticket_types:event.ticket_types.filter(tier=>tier.active)};
  });
}

export async function catalog(test = paystackTestMode()) {
  const {data,error} = await publishedEvents(test).gt('starts_at',new Date().toISOString()).order('starts_at');
  if (error) throw error;
  return catalogueEvents(data);
}

export async function publishedEvent(slug:string,test = paystackTestMode()) {
  const {data,error} = await publishedEvents(test).eq('slug',slug).maybeSingle();
  if (error) throw error;
  return data ? (await catalogueEvents([data]))[0] : null;
}

export async function publicPromoter(slug:string) {
  const test = paystackTestMode();
  const database = db();
  const {data:profile,error} = await database.from('promoter_profiles').select('privy_did,name,city,bio,verified_at')
    .eq('is_public',true)
    .eq('slug',slug).maybeSingle();
  if (error) throw error;
  if (!profile) return null;
  const [list,membership] = await Promise.all([
    publishedEvents(test).eq('promoter_did',profile.privy_did).eq('is_test',test).gt('starts_at',new Date().toISOString()).order('starts_at'),
    database.rpc('outsyd_pro_plan',{p_did:profile.privy_did,p_domain:test ? 'test' : 'live'}),
  ]);
  if (list.error) throw list.error;
  if (membership.error) throw membership.error;
  if (!membership.data && !list.data.length) return null;
  return {name:profile.name,city:profile.city,bio:profile.bio,verified:Boolean(profile.verified_at && membership.data==='premium'),events:await catalogueEvents(list.data)};
}

export async function getOrder(id: string, did?: string): Promise<Order | null> {
  let query = db().from('orders').select('*').eq('id', id);
  if (did) query = query.eq('privy_did', did);
  const { data, error } = await query.maybeSingle();
  if (error) throw error;
  return data as Order | null;
}

export class RequestError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

export async function answer(work: () => Promise<unknown>) {
  try {
    return Response.json(await work(), { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    if (error instanceof RequestError) return Response.json({ error: error.message }, { status: error.status });
    console.error('Outsyd request failed', error instanceof Error ? error.message : 'Database or upstream request failed');
    return Response.json({ error: 'The request could not be completed. Try again shortly.' }, { status: 503 });
  }
}
