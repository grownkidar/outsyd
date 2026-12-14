import 'server-only';
import { randomUUID } from 'node:crypto';
import type { PromoterDashboard,PromoterEvent,PromoterEventInput,PromoterProfile,PromoterProfileInput } from '@/lib/promoter';
import { normalizeUsername } from '@/lib/profile';
import { ticketChainMatchesMode } from '@/lib/ticket-chains';
import { db,promoterAvatarUrl,RequestError } from './db';
import { linkedWalletAddresses } from './auth';
import { proDomain } from './pro-billing';
import { configuredAddress,configuredChain,chainClient } from './payments';
import { requireCompletedProfile } from './profiles';
import { promoterRegistration,registrationStatus } from './promoter-registration';
import { verifyEntryCode } from './ticket-entry';

const eventFields = 'id,slug,title,description,starts_at,ends_at,venue,city,category,image_url,published,is_test,max_tickets_per_user,ratings_enabled,promoter_featured,promoter_verified_at,promoter_free_listing,ticket_types(id,name,price_kobo,eth_wei,capacity,active)';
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
    database.from('events').select(eventFields,{count:'exact'}).eq('promoter_did',did).eq('is_test',testDomain())
      .order('starts_at',{ascending:false}).range(page*20,page*20+19),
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
  const {data,error} = await db().rpc('outsyd_save_promoter_event',{
    p_did:did,p_domain:proDomain(),p_event:id ?? null,p_details:{...details,slug:(base || 'event')+'-'+randomUUID().slice(0,8)},p_tiers:ticket_types,
  });
  expected(error);
  return {id:data};
}

async function ownEvent(did:string,event:string) {
  await requirePro(did,'premium');
  const {data,error} = await db().from('events').select('id').eq('id',event).eq('promoter_did',did).eq('is_test',testDomain()).maybeSingle();
  expected(error);
  if (!data) throw new RequestError('Event not found in your workspace.',404);
}
async function accountForUsername(value:string) {
  const {data,error} = await db().from('profiles').select('privy_did').eq('details->>username',normalizeUsername(value)).maybeSingle();
  expected(error);
  if (!data) throw new RequestError('No Outsyd account was found for @'+normalizeUsername(value)+'.',404);
  return data.privy_did as string;
}

export async function eventTools(did:string,event:string) {
  await ownEvent(did,event);
  const database = db();
  const [team,discounts] = await Promise.all([
    database.from('promoter_team').select('profiles(details)').eq('event_id',event).limit(100),
    database.from('promoter_discounts').select('code,percent,max_uses,expires_at,active').eq('event_id',event).order('code').limit(100),
  ]);
  expected(team.error);expected(discounts.error);
  const rows = team.data as unknown as {profiles:{details:{username?:string}}|null}[];
  return {team:rows.flatMap(({profiles})=>profiles?.details.username ? [profiles.details.username] : []),discounts:discounts.data};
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

export async function checkInPromoterTicket(did:string,event:string,code:string) {
  const ticket = verifyEntryCode(code);
  const {data,error} = await db().rpc('outsyd_check_in_ticket',{
    p_actor:did,p_event:event,p_ticket:ticket.ticket,p_wallet:ticket.wallet,p_transfer:ticket.transfer,
  });
  expected(error);
  return {checkedInAt:data};
}

function csvCell(value:unknown) {
  const text = String(value ?? '');
  const safe = /^\s*[=+\-@\t\r]/.test(text) ? "'"+text : text;
  return '"'+safe.replaceAll('"','""')+'"';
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
