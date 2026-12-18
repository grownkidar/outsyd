import 'server-only';
import { randomUUID } from 'node:crypto';
import { isUndisclosedLocation } from '@/lib/catalog';
import { csvCell } from '@/lib/csv';
import type { PromoterDashboard,PromoterEvent,PromoterEventInput,PromoterProfile,PromoterProfileInput } from '@/lib/promoter';
import { normalizeUsername } from '@/lib/profile';
import { ticketChainMatchesMode } from '@/lib/ticket-chains';
import type { EventActivationReport,TicketActivation } from '@/lib/ticket-view';
import { db,promoterAvatarUrl,RequestError } from './db';
import { linkedWalletAddresses } from './auth';
import { proDomain } from './pro-billing';
import { configuredAddress,configuredChain,chainClient } from './payments';
import { requireCompletedProfile } from './profiles';
import { promoterRegistration,registrationStatus } from './promoter-registration';
import { verifyEntryCode } from './ticket-entry';

const eventFields = 'id,slug,title,description,starts_at,ends_at,venue,city,category,image_url,published,is_test,max_tickets_per_user,max_tickets_per_transaction,ticket_transfers_allowed,ratings_enabled,countdown_enabled,promoter_featured,promoter_verified_at,promoter_free_listing,ticket_types(id,name,price_kobo,eth_wei,capacity,active,sales_cutoff_at,late_price_kobo)';
const profileFields = 'slug,name,city,bio,avatar_object';
const testDomain = () => proDomain()==='test';

export async function requirePro(did:string,minimum:'free'|'basic'|'premium'='free') {
  const {data,error} = await db().rpc('outsyd_promoter_plan',{p_did:did,p_domain:proDomain()});
  if (error) throw error;
  if (data!=='basic' && data!=='premium' && data!=='free') throw new RequestError('Complete promoter registration and activate an Outsyd Pro plan.',403);
  if (minimum==='premium' && data!=='premium') throw new RequestError('This feature requires Outsyd Pro Premium.',403);
  if (minimum==='basic' && data==='free') throw new RequestError('This feature requires a paid Outsyd Pro plan.',403);
  return data;
}
function expected(error:{code?:string;message:string}|null) {
  if (error?.code==='P0001') throw new RequestError(error.message,409);
  if (error) throw error;
}

export async function promoterDashboard(did:string,page:number):Promise<PromoterDashboard> {
  const plan = await requirePro(did);
  const database = db();
  const [profile,registration,list,metrics] = await Promise.all([
    plan==='free' ? {data:null,error:null} : database.from('promoter_profiles').select(profileFields).eq('privy_did',did).eq('is_public',true).maybeSingle(),
    plan==='free' ? null : promoterRegistration(did,proDomain()),
    database.from('events').select(eventFields,{count:'exact'}).eq('promoter_did',did).eq('is_test',testDomain()).is('ticket_types.removed_at',null)
      .order('created_at',{ascending:false,nullsFirst:false}).order('published_at',{ascending:false,nullsFirst:false})
      .order('starts_at',{ascending:false}).order('id').range(page*20,page*20+19),
    plan==='free' ? {data:[],error:null} : database.rpc('outsyd_promoter_metrics',{p_actor:did,p_domain:proDomain()}),
  ]);
  expected(profile.error);expected(list.error);expected(metrics.error);
  const publicProfile = profile.data;
  return {profile:publicProfile ? {slug:publicProfile.slug,name:publicProfile.name,city:publicProfile.city,bio:publicProfile.bio,
    avatar:promoterAvatarUrl(publicProfile.avatar_object)} : null,
    registrationDetails:registrationStatus(registration).details,events:list.data as unknown as PromoterEvent[],metrics:metrics.data,total:list.count ?? 0};
}

export async function savePromoterProfile(did:string,details:PromoterProfileInput) {
  await requirePro(did,'basic');
  const member = await requireCompletedProfile(did);
  if (!member) throw new RequestError('Complete your personal profile first.',409);
  const {data,error} = await db().rpc('outsyd_save_promoter_profile',{p_did:did,p_domain:proDomain(),p_slug:member.username,p_details:details});
  if (error?.code==='23505') throw new RequestError('That public handle is already in use. Choose a new username in Profile.',409);
  expected(error);
  return {slug:data};
}

export async function savePromoterAvatar(did:string,image:Buffer|null):Promise<{profile:PromoterProfile}> {
  await requirePro(did,'basic');
  const database = db();
  const profiles = database.from('promoter_profiles');
  const {data:previous,error:readError} = await profiles.select('avatar_object').eq('privy_did',did).eq('is_public',true).maybeSingle();
  if (readError) throw readError;
  if (!previous) throw new RequestError('Save your promoter profile before adding a photo.',409);
  const storage = database.storage.from('outsyd-media');
  const object = image ? `promoter-avatars/${randomUUID()}.webp` : null;
  if (image && object) {
    const {error} = await storage.upload(object,image,{contentType:'image/webp',upsert:false,cacheControl:'3600'});
    if (error) throw error;
  }
  const change = profiles.update({avatar_object:object}).eq('privy_did',did).eq('is_public',true);
  const {data,error} = await (previous.avatar_object ? change.eq('avatar_object',previous.avatar_object) : change.is('avatar_object',null))
    .select(profileFields).maybeSingle();
  if (error) throw error;
  if (!data) {
    if (object) await storage.remove([object]);
    throw new RequestError('Your promoter photo changed. Please try again.',409);
  }
  if (previous.avatar_object?.startsWith('promoter-avatars/')) {
    const {error:removeError} = await storage.remove([previous.avatar_object]);
    if (removeError) console.error('Outsyd could not clean up a replaced promoter photo.');
  }
  return {profile:{slug:data.slug,name:data.name,city:data.city,bio:data.bio,avatar:promoterAvatarUrl(data.avatar_object)}};
}

export async function savePromoterEvent(did:string,input:PromoterEventInput) {
  await requirePro(did);
  const {id,ticket_types,...details} = input;
  const base = input.title.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,65).replace(/-$/,'');
  const domain = proDomain();
  const database = db();
  let slug = (base || 'event')+'-'+randomUUID().slice(0,8);
  if (id) {
    const {data,error:eventError} = await database.from('events').select('slug').eq('id',id).eq('promoter_did',did).eq('is_test',domain==='test').maybeSingle();
    if (eventError) throw eventError;
    if (!data) throw new RequestError('Event not found in your workspace.',404);
    slug = data.slug;
  }
  const {data,error} = await database.rpc('outsyd_save_promoter_event',{
    p_did:did,p_domain:domain,p_event:id ?? null,p_details:{...details,slug},p_tiers:ticket_types,
  });
  expected(error);
  return {id:data};
}

export async function ownEvent(did:string,event:string,minimum:'basic'|'premium'='premium') {
  await requirePro(did,minimum);
  const {data,error} = await db().from('events').select('id,title,venue,city').eq('id',event).eq('promoter_did',did).eq('is_test',testDomain()).maybeSingle();
  expected(error);
  if (!data) throw new RequestError('Event not found in your workspace.',404);
  return data;
}
async function accountForUsername(value:string) {
  const {data,error} = await db().from('profiles').select('privy_did').eq('details->>username',normalizeUsername(value)).maybeSingle();
  expected(error);
  if (!data) throw new RequestError('No Outsyd account was found for @'+normalizeUsername(value)+'.',404);
  return data.privy_did as string;
}

export async function eventTools(did:string,event:string) {
  const listing = await ownEvent(did,event);
  const database = db();
  const [team,discounts,location] = await Promise.all([
    database.from('promoter_team').select('profiles(details)').eq('event_id',event).limit(100),
    database.from('promoter_discounts').select('code,percent,max_uses,expires_at,active').eq('event_id',event).order('code').limit(100),
    isUndisclosedLocation(listing.venue) || isUndisclosedLocation(listing.city)
      ? database.from('event_ticket_venues').select('venue').eq('event_id',event).maybeSingle()
      : {data:null,error:null},
  ]);
  expected(team.error);expected(discounts.error);expected(location.error);
  const rows = team.data as unknown as {profiles:{details:{username?:string}}|null}[];
  return {team:rows.flatMap(({profiles})=>profiles?.details.username ? [profiles.details.username] : []),discounts:discounts.data,
    ticketVenue:location.data?.venue ?? null};
}

export async function saveTicketVenue(did:string,event:string,venue:string|null) {
  await requirePro(did,'premium');
  const {error} = await db().rpc('outsyd_set_ticket_venue',{p_did:did,p_domain:proDomain(),p_event:event,p_venue:venue});
  expected(error);
}

export async function changeTeam(did:string,event:string,username:string,remove:boolean) {
  await ownEvent(did,event);
  const member = await accountForUsername(username);
  if (member===did) throw new RequestError('You already have access as the event promoter.',409);
  const table = db().from('promoter_team');
  const {error} = remove ? await table.delete().eq('event_id',event).eq('member_did',member)
    : await table.upsert({event_id:event,member_did:member},{onConflict:'event_id,member_did',ignoreDuplicates:true});
  expected(error);
}
export async function saveDiscount(did:string,event:string,discount:{code:string;percent:number;max_uses:number;expires_at:string|null;active:boolean}) {
  await ownEvent(did,event);
  const {error} = await db().from('promoter_discounts').upsert({event_id:event,...discount},{onConflict:'event_id,code'});
  expected(error);
}

export async function distribute(did:string,id:string,event:string,tier:string,usernames:string[]) {
  await ownEvent(did,event);
  const chain = configuredChain();
  if (!ticketChainMatchesMode(chain.id,testDomain())) throw new RequestError('The ticket issuer does not match this payment environment.',409);
  const address = configuredAddress('NFT_CONTRACT_ADDRESS').toLowerCase();
  if (!process.env.NFT_MINTER_PRIVATE_KEY || !process.env.CRON_SECRET || await chainClient().getChainId()!==chain.id) {
    throw new RequestError('The ticket issuer is unavailable.',503);
  }
  const people = await Promise.all(usernames.map(async(username)=>{
    const did = await accountForUsername(username);
    const [wallet] = await linkedWalletAddresses(did);
    if (!wallet) throw new RequestError('@'+username+' needs a linked Ethereum wallet.',409);
    return {did,wallet};
  }));
  const {data,error} = await db().rpc('outsyd_issue_promoter_grants',{
    p_id:id,p_did:did,p_domain:proDomain(),p_event:event,p_tier:tier,p_people:people,p_chain:chain.id,p_contract:address,
  });
  expected(error);
  return {count:data};
}

export async function createEventActivationLink(did:string,event:string) {
  await ownEvent(did,event,'basic');
  const links = db().from('promoter_activation_links');
  const created = await links.upsert({event_id:event},{onConflict:'event_id',ignoreDuplicates:true});
  expected(created.error);
  const {data,error} = await links.select('id').eq('event_id',event).single();
  expected(error);
  return {link:data!.id as string};
}

export async function eventActivationReport(did:string,event:string,page:number):Promise<EventActivationReport> {
  const {title} = await ownEvent(did,event,'basic');
  const database = db();
  const pageSize = 25;
  const [link,log] = await Promise.all([
    database.from('promoter_activation_links').select('id').eq('event_id',event).maybeSingle(),
    database.from('promoter_checkins').select('ticket_id,checked_in_at,scanned_by,tickets!inner(owner_did,orders!inner(ticket_types!inner(name)))',{count:'exact'})
      .eq('event_id',event).order('checked_in_at',{ascending:false}).order('ticket_id').range(page*pageSize,(page+1)*pageSize-1),
  ]);
  expected(link.error);expected(log.error);
  const rows = log.data as unknown as {
    ticket_id:string;checked_in_at:string;scanned_by:string;
    tickets:{owner_did:string|null;orders:{ticket_types:{name:string}}};
  }[];
  const people = [...new Set(rows.flatMap(row=>[row.scanned_by,row.tickets.owner_did]).filter((id):id is string=>Boolean(id)))];
  const profiles = people.length ? await database.from('profiles').select('privy_did,username:details->>username').in('privy_did',people)
    : {data:[],error:null};
  expected(profiles.error);
  const names = new Map(profiles.data?.map(({privy_did,username})=>[privy_did,username]));
  return {title,link:link.data?.id ?? null,total:log.count ?? 0,pageSize,records:rows.map(row=>({
    ticketId:row.ticket_id,tier:row.tickets.orders.ticket_types.name,activatedAt:row.checked_in_at,
    attendee:names.get(row.tickets.owner_did ?? '') ?? null,activatedBy:names.get(row.scanned_by) ?? null,
  }))};
}

export async function eventForActivationLink(did:string,link:string) {
  const {data,error} = await db().rpc('outsyd_scan_link_event',{p_actor:did,p_link:link,p_domain:proDomain()})
    .maybeSingle<{id:string;title:string}>();
  expected(error);
  if (!data) throw new RequestError('This scanner is unavailable for your account. Ask the promoter to check your access and link.',403);
  return data;
}

export async function checkInPromoterTicket(did:string,link:string,code:string) {
  const ticket = verifyEntryCode(code);
  const event = await eventForActivationLink(did,link);
  const {data,error} = await db().rpc('outsyd_activate_ticket',{
    p_actor:did,p_event:event.id,p_ticket:ticket.ticket,p_wallet:ticket.wallet,p_transfer:ticket.transfer,
    p_expires_at:new Date(ticket.exp).toISOString(),
  }).single<TicketActivation>();
  expected(error);
  if (!data) throw new RequestError('Could not confirm the ticket activation.',503);
  return data;
}

export async function attendeeExport(did:string,event:string) {
  await ownEvent(did,event);
  const database = db();
  const rows = [['Ticket reference','Tier','Attendee username','Issued at','Checked in at']];
  for (let offset=0;;offset+=500) {
    const {data,error} = await database.from('tickets')
      .select('id,owner_did,minted_at,promoter_checkins(checked_in_at),orders!inner(ticket_types!inner(event_id,name))')
      .eq('orders.ticket_types.event_id',event).not('minted_at','is',null).order('id').range(offset,offset+499);
    expected(error);
    const batch = data as unknown as {id:string;owner_did:string|null;minted_at:string;promoter_checkins:{checked_in_at:string}|null;orders:{ticket_types:{name:string}}}[];
    const owners = [...new Set(batch.flatMap(item=>item.owner_did ? [item.owner_did] : []))];
    const profiles = owners.length ? await database.from('profiles').select('privy_did,details').in('privy_did',owners) : {data:[],error:null};
    expected(profiles.error);
    const names = new Map(profiles.data?.map(({privy_did,details})=>[privy_did,details.username]));
    for (const item of batch) rows.push([item.id,item.orders.ticket_types.name,names.get(item.owner_did ?? '') ?? '',
      item.minted_at,item.promoter_checkins?.checked_in_at ?? '']);
    if (batch.length<500) break;
  }
  return {csv:rows.map(row=>row.map(csvCell).join(',')).join('\r\n')};
}
