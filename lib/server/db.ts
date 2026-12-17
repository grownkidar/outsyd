import 'server-only';
import { createClient } from '@supabase/supabase-js';
import type { Event,Tier } from '@/lib/catalog';
import { ticketTierAt } from '@/lib/ticket-sale';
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
  method: 'card' | 'bank_transfer' | 'eth' | 'grant' | 'free';
  price_kobo: number;
  quantity: number;
  eth_wei: string | null;
  chain_id: number;
  treasury_address: string | null;
  checkout_url: string | null;
  submitted_hash: string | null;
  payment_ref: string | null;
  ticket_finance_policy?: string | null;
  status: 'pending' | 'paid' | 'payment_review';
  created_at: string;
  expires_at: string;
  paid_at: string | null;
};

function publishedEvents(test = paystackTestMode()) {
  const query = db().from('events')
    .select('id,slug,title,description,starts_at,ends_at,published_at,venue,city,category,image_url,featured,is_test,preview_only,collections,max_tickets_per_user,max_tickets_per_transaction,ticket_transfers_allowed,ratings_enabled,countdown_enabled,promoter_free_listing,promoter_did,ticket_types(id,name,price_kobo,eth_wei,active,sales_cutoff_at,late_price_kobo)')
    .eq('published',true);
  return test ? query.or('promoter_did.is.null,is_test.eq.true') : query.eq('is_test',false);
}

type EventRow = Omit<Event,'ticket_types'> & {promoter_did:string|null;ticket_types:(Tier & {active:boolean})[]};
type EventPromoter = {event_id:string;slug:string|null;name:string|null;badge:import('@/lib/organizer').ProBadgeState|null;premium:boolean;featured:boolean;restricted:boolean;avatar_object:string|null};

export function promoterAvatarUrl(object:string|null) {
  return object ? db().storage.from('outsyd-media').getPublicUrl(object).data.publicUrl : null;
}

export async function catalogueEvents(rows:EventRow[]):Promise<Event[]> {
  const ids = rows.filter(event=>event.promoter_did).map(event=>event.id);
  if (!rows.length) return [];
  const links = new Map<string,EventPromoter>();
  const database = db();
  const [promoters,ratings] = await Promise.all([
    ids.length ? database.rpc('outsyd_public_promoter_events_v3',{p_events:[...new Set(ids)]}) : {data:[],error:null},
    database.rpc('outsyd_event_rating_summary',{p_events:rows.map(event=>event.id)}),
  ]);
  if (promoters.error) throw promoters.error;
  if (ratings.error) throw ratings.error;
  for (const item of promoters.data as EventPromoter[]) links.set(item.event_id,item);
  const summaries = new Map((ratings.data as {event_id:string;average:number;votes:number}[]).map(row=>[row.event_id,row]));
  const now = Date.now();
  return rows.flatMap(({promoter_did,...event})=>{
    const item = links.get(event.id);
    if (item?.restricted) return [];
    const promoter = item?.slug && item.name ? {slug:item.slug,name:item.name,badge:item.badge,premium:item.premium,avatar:promoterAvatarUrl(item.avatar_object)} : undefined;
    const summary = summaries.get(event.id);
    return {...event,promoter,communityRating:summary?.average ?? null,ratingCount:summary?.votes ?? 0,
      featured:event.featured || Boolean(item?.featured),featurePriority:event.featured ? 2 : Number(Boolean(item?.featured)),
      max_tickets_per_transaction:promoter_did && !item?.premium ? 1 : event.max_tickets_per_transaction,
      ticket_types:event.preview_only ? [] : event.ticket_types.filter(tier=>tier.active && ticketTierAt(tier,now)!==null)};
  });
}

export async function catalog(test = paystackTestMode()) {
  const {data,error} = await publishedEvents(test).gt('starts_at',new Date().toISOString()).order('starts_at');
  if (error) throw error;
  return data as EventRow[];
}

export async function ongoingEventRows(now:string,test:boolean) {
  const {data,error} = await publishedEvents(test).eq('is_test',test).eq('preview_only',false)
    .lte('starts_at',now).gt('ends_at',now).order('starts_at',{ascending:false});
  if (error) throw error;
  return data as EventRow[];
}

export async function publishedEvent(slug:string,test = paystackTestMode()) {
  const {data,error} = await publishedEvents(test).eq('slug',slug).maybeSingle();
  if (error) throw error;
  return data as EventRow|null;
}

export async function publicPromoter(slug:string) {
  const test = paystackTestMode();
  const database = db();
  const {data:profile,error} = await database.from('promoter_profiles').select('privy_did,name,city,bio,avatar_object')
    .eq('is_public',true)
    .eq('slug',slug).maybeSingle();
  if (error) throw error;
  if (!profile) return null;
  const domain:'test'|'live' = test ? 'test' : 'live';
  const [membership,approval,badge,registration] = await Promise.all([
    database.rpc('outsyd_pro_plan',{p_did:profile.privy_did,p_domain:domain}),
    database.rpc('outsyd_organizer_approved',{p_did:profile.privy_did,p_domain:domain}),
    database.rpc('outsyd_promoter_badge',{p_did:profile.privy_did,p_domain:domain}),
    database.from('promoter_registrations').select('category:organizer_details->>category,website:organizer_details->>website,social:organizer_details->>social')
      .eq('privy_did',profile.privy_did).eq('domain',domain).maybeSingle(),
  ]);
  if (membership.error) throw membership.error;
  if (approval.error) throw approval.error;
  if (badge.error) throw badge.error;
  if (registration.error) throw registration.error;
  if (!approval.data) return null;
  const events:EventRow[] = [];
  const pageSize = 200;
  for (let offset=0;;offset+=pageSize) {
    const {data,error} = await publishedEvents(test).eq('promoter_did',profile.privy_did).eq('is_test',test)
      .order('starts_at',{ascending:false}).order('id').range(offset,offset+pageSize-1);
    if (error) throw error;
    const batch = data as EventRow[];
    events.push(...batch);
    if (batch.length<pageSize) break;
  }
  if (!membership.data && !events.length) return null;
  return {name:profile.name,city:profile.city,bio:profile.bio,avatar:promoterAvatarUrl(profile.avatar_object),domain,
    badge:badge.data,category:registration.data?.category,website:registration.data?.website,social:registration.data?.social,events};
}

export const ticketWorkspaceJoin = 'orders!inner(ticket_types!inner(events!inner(id)))';

export async function getOrder(id: string, did?: string, testWorkspace?:boolean): Promise<Order | null> {
  const fields = testWorkspace===undefined ? '*' : '*,ticket_types!inner(events!inner(id))';
  let query = db().from('orders').select(fields).eq('id', id);
  if (did) query = query.eq('privy_did', did);
  if (testWorkspace!==undefined) query = query.eq('ticket_types.events.is_test',testWorkspace);
  const { data, error } = await query.maybeSingle();
  if (error) throw error;
  return data as Order | null;
}

export class RequestError extends Error {
  constructor(message: string, public status: number, public retryAfter?: number) { super(message); }
}

export async function answer(work: () => Promise<unknown>) {
  const headers = new Headers({ 'Cache-Control': 'private, no-store' });
  try {
    return Response.json(await work(), { headers });
  } catch (error) {
    if (error instanceof RequestError) {
      if (error.retryAfter !== undefined) headers.set('Retry-After', String(error.retryAfter));
      return Response.json({ error: error.message }, { status: error.status, headers });
    }
    const message = error instanceof Error ? error.message : 'Database or upstream request failed';
    console.error('Outsyd request failed', message.replace(/https?:\/\/[^\s)]+/gi,'[upstream URL]'));
    return Response.json({ error: 'The request could not be completed. Try again shortly.' }, { status: 503, headers });
  }
}
