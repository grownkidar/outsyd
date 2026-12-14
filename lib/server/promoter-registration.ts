import 'server-only';
import { createHmac,randomUUID,timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { db,RequestError } from './db';
import { hasHostedDatabase } from './mode';
import { requireCompletedProfile } from './profiles';

type Domain = 'test'|'live';
const linkLifetime = 30 * 60 * 1000;
const registrationFields = 'attempt_id,started_at,verification_url,verified_at,failed_at,free_activated_at';

function config(domain:Domain) {
  const suffix = domain.toUpperCase();
  const partner = process.env['SMILE_ID_PARTNER_'+suffix]?.trim();
  const key = process.env['SMILE_ID_KEY_'+suffix]?.trim();
  const app = process.env.APP_URL?.trim();
  const privacy = process.env.PROMOTER_PRIVACY_URL?.trim();
  if (!partner || !key || !app?.startsWith('https://') || !privacy?.startsWith('https://')) return null;
  return {partner,key,app,privacy,host:domain==='test' ? 'https://testapi.smileidentity.com' : 'https://api.smileidentity.com'};
}

async function smileRequest(settings:NonNullable<ReturnType<typeof config>>,path:string,body?:FormData) {
  async function request(path:string,options:RequestInit) {
    const response = await fetch(settings.host+path,{...options,cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)})
      .catch(()=>null);
    if (!response?.ok) throw new RequestError('Identity verification is temporarily unavailable. Please try again.',503);
    return response.json().catch(()=>null);
  }
  const token = z.object({token:z.string().min(1)}).safeParse(await request('/v3/token',{method:'POST',
    headers:{'SmileID-Partner-ID':settings.partner,'SmileID-API-Key':settings.key}}));
  if (!token.success) throw new RequestError('Identity verification is temporarily unavailable.',503);
  return request(path,{method:body ? 'POST' : 'GET',body,headers:{'SmileID-Partner-ID':settings.partner,'SmileID-Token':token.data.token}});
}

export async function promoterRegistration(did:string,domain:Domain) {
  if (!hasHostedDatabase()) return null;
  const {data,error} = await db().from('promoter_registrations').select(registrationFields)
    .eq('privy_did',did).eq('domain',domain).maybeSingle();
  if (error) throw error;
  return data;
}

export function registrationStatus(row:Awaited<ReturnType<typeof promoterRegistration>>,domain:Domain) {
  return {
    available:Boolean(hasHostedDatabase() && config(domain)),
    state:row?.verified_at ? 'verified' : row?.failed_at ? 'failed'
      : row && Date.parse(row.started_at)+linkLifetime>Date.now() ? 'pending' : 'new',
  } as const;
}

export async function startPromoterRegistration(did:string,domain:Domain) {
  const settings = config(domain);
  if (!hasHostedDatabase() || !settings) throw new RequestError('Promoter verification is awaiting configuration.',503);
  await requireCompletedProfile(did);
  const row = await promoterRegistration(did,domain);
  const {state} = registrationStatus(row,domain);
  if (state==='verified') return {url:'/promoters'};
  if (state==='pending' && row?.verification_url) return {url:row.verification_url};
  if (state==='pending') throw new RequestError('Your verification link is being prepared. Try again shortly.',409);
  const table = db().from('promoter_registrations');
  const entry = {attempt_id:randomUUID(),callback_token:randomUUID(),started_at:new Date().toISOString(),verification_url:null,failed_at:null};
  const reserved = row ? await table.update(entry).eq('attempt_id',row.attempt_id).is('verified_at',null).select('attempt_id').maybeSingle()
    : await table.insert({...entry,privy_did:did,domain}).select('attempt_id').single();
  if (reserved.error?.code==='23505' || (!reserved.error && !reserved.data)) {
    throw new RequestError('Your verification link is being prepared. Try again shortly.',409);
  }
  if (reserved.error) throw reserved.error;
  const callback = new URL('/api/promoter-verification/'+domain,settings.app);
  callback.searchParams.set('token',entry.callback_token);
  const body = new FormData();
  body.set('name','Outsyd promoter registration');
  body.set('id_types',JSON.stringify([{country:'NG',id_type:'NIN_V2',verification_method:'biometric_kyc'}]));
  body.set('notice_privacy_policy_url',settings.privacy);
  body.set('is_single_use','true');
  body.set('user_id',entry.attempt_id);
  body.set('expires_at',new Date(Date.parse(entry.started_at)+linkLifetime).toISOString());
  body.set('callback_url',callback.href);
  body.set('redirect_url',new URL('/promoters',settings.app).href);
  let url:URL;
  try {
    const response = z.object({link:z.url(),user_id:z.literal(entry.attempt_id)}).safeParse(await smileRequest(settings,'/v3/smile_links',body));
    if (!response.success) throw new RequestError('Could not prepare an identity verification link.',503);
    url = new URL(response.data.link);
    if (url.origin!=='https://links.usesmileid.com' || url.username || url.password) throw new RequestError('Unexpected identity verification link.',503);
  } catch (error) {
    await table.update({failed_at:new Date().toISOString()}).eq('attempt_id',entry.attempt_id).is('verified_at',null);
    throw error;
  }
  const {error} = await table.update({verification_url:url.href}).eq('attempt_id',entry.attempt_id).is('verified_at',null).is('failed_at',null);
  if (error) throw error;
  return {url:url.href};
}

export async function confirmPromoterRegistration(request:Request,domain:Domain) {
  const settings = config(domain);
  if (!settings) throw new RequestError('Verification is unavailable.',503);
  const timestamp = request.headers.get('response-timestamp') ?? '';
  const signature = Buffer.from(request.headers.get('response-signature') ?? '','base64');
  const expected = createHmac('sha256',settings.key).update(timestamp+settings.partner+'sid_request').digest();
  if (!Number.isFinite(Date.parse(timestamp)) || Math.abs(Date.now()-Date.parse(timestamp))>10*60000 ||
    signature.length!==expected.length || !timingSafeEqual(signature,expected)) throw new RequestError('Invalid verification signature.',401);
  const token = new URL(request.url).searchParams.get('token');
  const userId = request.headers.get('user-id') ?? '';
  const jobId = request.headers.get('smileid-job-id') ?? '';
  if (!z.uuid().safeParse(token).success || !z.uuid().safeParse(userId).success || !/^job_[a-zA-Z0-9]+$/.test(jobId)) {
    throw new RequestError('Invalid verification reference.',400);
  }
  const table = db().from('promoter_registrations');
  const {data,error} = await table.select('attempt_id,verified_at').eq('attempt_id',userId)
    .eq('domain',domain).eq('callback_token',token!).maybeSingle();
  if (error) throw error;
  if (!data || data.verified_at) return {received:true};
  const result = z.object({job_id:z.literal(jobId),user_id:z.literal(userId),status:z.enum(['clear','attention','block','error'])})
    .safeParse(await smileRequest(settings,'/v3/status/'+jobId));
  if (!result.success) throw new RequestError('Verification results are still being confirmed.',503);
  const now = new Date().toISOString();
  const saved = await table.update(result.data.status==='clear' ? {verified_at:now,failed_at:null,verification_url:null}
    : {failed_at:now,verification_url:null}).eq('attempt_id',userId).is('verified_at',null);
  if (saved.error) throw saved.error;
  return {received:true};
}

export async function requirePromoterRegistration(did:string,domain:Domain) {
  const row = await promoterRegistration(did,domain);
  if (!row?.verified_at) throw new RequestError('Register and verify your identity as a promoter first.',403);
  return row;
}

export async function activateFree(did:string,domain:Domain) {
  const row = await requirePromoterRegistration(did,domain);
  const {error} = await db().from('promoter_registrations').update({free_activated_at:new Date().toISOString()})
    .eq('attempt_id',row.attempt_id).is('free_activated_at',null);
  if (error) throw error;
}
