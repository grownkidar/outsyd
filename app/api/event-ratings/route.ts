import { z } from 'zod';
import { authenticate } from '@/lib/server/auth';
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
    const {data,error} = await db().from('event_member_ratings').select('stars,events!inner(id)')
      .eq('event_id',input.data).eq('privy_did',did).eq('events.published',true).eq('events.promoter_free_listing',false).maybeSingle();
    if (error) throw error;
    return {ownRating:data?.stars ?? null};
  });
}

export function POST(request:Request) {
  return answer(async()=>{
    const did = await member(request);
    const input = rating.safeParse(await request.json().catch(()=>null));
    if (!input.success) throw new RequestError('Choose a rating from one to five stars.',400);
    const {eventId,stars} = input.data;
    const {data,error} = await db().rpc('outsyd_rate_event',{p_event:eventId,p_did:did,p_test:paystackTestMode(),p_stars:stars}).single();
    if (error?.code==='P0001') throw new RequestError(error.message,409);
    if (error) throw error;
    const summary = data as {average:number;votes:number};
    return {ownRating:stars,communityRating:summary.average,ratingCount:summary.votes};
  });
}
