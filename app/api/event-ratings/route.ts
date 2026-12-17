import { readJson } from '@/lib/server/request-body';
import { z } from 'zod';
import { authenticate,linkedWalletAddresses } from '@/lib/server/auth';
import { answer,db,RequestError } from '@/lib/server/db';
import { requireActiveMember } from '@/lib/server/member-settings';
import { hasHostedDatabase,paystackTestMode } from '@/lib/server/mode';

const rating = z.object({eventId:z.uuid(),stars:z.number().int().min(1).max(5)});

async function member(request:Request) {
  const did = await authenticate(request);
  await requireActiveMember(did);
  if (!hasHostedDatabase()) throw new RequestError('Ratings are unavailable in this preview.',503);
  return did;
}

export function GET(request:Request) {
  return answer(async()=>{
    const did = await member(request);
    const input = z.uuid().safeParse(new URL(request.url).searchParams.get('event'));
    if (!input.success) throw new RequestError('Choose a valid event.',400);
    const database = db();
    const {data:initial,error:initialError} = await database.rpc('outsyd_event_member_rating_status',{
      p_event:input.data,p_did:did,p_test:paystackTestMode(),
    }).maybeSingle<{can_rate:boolean;own_rating:number|null}>();
    if (initialError) throw initialError;
    if (initial?.can_rate) return {canRate:true,ownRating:initial.own_rating};
    const wallets = initial ? await linkedWalletAddresses(did).catch(()=>[]) : [];
    const {data,error} = await database.rpc('outsyd_rating_eligibility',{
      p_event:input.data,p_did:did,p_test:paystackTestMode(),p_wallets:wallets,
    }).maybeSingle<{can_rate:boolean;own_rating:number|null;reason:string|null}>();
    if (error) throw error;
    return {canRate:data?.can_rate ?? false,ownRating:data?.own_rating ?? null,reason:data?.reason ?? 'unavailable'};
  });
}

export function POST(request:Request) {
  return answer(async()=>{
    const did = await member(request);
    const input = rating.safeParse(await readJson(request));
    if (!input.success) throw new RequestError('Choose a rating from one to five stars.',400);
    const {eventId,stars} = input.data;
    const database = db();
    const test = paystackTestMode();
    const eligibility = await database.rpc('outsyd_event_member_rating_status',{p_event:eventId,p_did:did,p_test:test}).maybeSingle<{can_rate:boolean}>();
    if (eligibility.error) throw eligibility.error;
    if (eligibility.data && !eligibility.data.can_rate) {
      const wallets = await linkedWalletAddresses(did).catch(()=>[]);
      if (wallets.length) {
        const claim = await database.rpc('outsyd_claim_rating_wallet_ticket',{p_event:eventId,p_did:did,p_wallets:wallets,p_test:test});
        if (claim.error) throw claim.error;
      }
    }
    const {data,error} = await database.rpc('outsyd_rate_event',{p_event:eventId,p_did:did,p_test:test,p_stars:stars}).single();
    if (error?.code==='P0001') throw new RequestError(error.message,409);
    if (error) throw error;
    const summary = data as {average:number;votes:number};
    return {ownRating:stars,communityRating:summary.average,ratingCount:summary.votes};
  });
}
