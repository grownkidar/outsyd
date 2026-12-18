import { z } from 'zod';
import { feedbackKinds,feedbackMessageLimit,type BetaFeedbackItem } from '@/lib/beta-feedback';
import { profileComplete } from '@/lib/profile';
import { authenticate } from '@/lib/server/auth';
import { answer,db,RequestError } from '@/lib/server/db';
import { requireActiveMember } from '@/lib/server/member-settings';
import { hasHostedDatabase,paystackTestMode } from '@/lib/server/mode';
import { getProfile } from '@/lib/server/profiles';
import { requireOrganizerAdmin } from '@/lib/server/promoter-registration';
import { readJson } from '@/lib/server/request-body';

const submission = z.strictObject({
  requestId:z.uuid(),
  kind:z.enum(feedbackKinds),
  message:z.string().trim().min(1,'Write a message before sending feedback.').max(feedbackMessageLimit),
});
const cursor = z.coerce.number().int().positive();
const pageSize = 50;

function requireTestWorkspace() {
  if (!paystackTestMode()) throw new RequestError('Not found.',404);
}

function feedbackDatabase() {
  if (!hasHostedDatabase()) throw new RequestError('Feedback is temporarily unavailable.',503);
  return db();
}

export function POST(request:Request) {
  return answer(async()=>{
    requireTestWorkspace();
    const did = await authenticate(request);
    await requireActiveMember(did);
    const parsed = submission.safeParse(await readJson(request));
    if (!parsed.success) throw new RequestError('Choose a feedback type and enter a message of up to 1,000 characters.',400);
    const input = parsed.data;
    const database = feedbackDatabase();
    const profile = await getProfile(did,{includeAvatar:false});
    if (!profile || !profileComplete(profile)) throw new RequestError('Complete your Profile before sending feedback.',409);

    const {data,error} = await database.rpc('outsyd_submit_beta_feedback',{
      p_did:did, p_request_id:input.requestId, p_username:profile.username,
      p_kind:input.kind, p_message:input.message,
    });
    if (error) throw error;
    if (data===false) throw new RequestError('You’ve sent several messages. Try again in a minute.',429,60);
    if (data!==true) throw new Error('Unexpected feedback submission response.');
    return {ok:true};
  });
}

export function GET(request:Request) {
  return answer(async()=>{
    requireTestWorkspace();
    const did = await authenticate(request);
    requireOrganizerAdmin(did);
    await requireActiveMember(did);
    const before = new URL(request.url).searchParams.get('before');
    const parsed = before===null ? null : cursor.safeParse(before);
    if (parsed && !parsed.success) throw new RequestError('Invalid feedback page.',400);
    const query = feedbackDatabase().from('beta_feedback').select('id,kind,username,message,created_at')
      .order('id',{ascending:false}).limit(pageSize+1);
    const {data,error} = await (parsed ? query.lt('id',parsed.data) : query);
    if (error) throw error;
    const items = (data as BetaFeedbackItem[]).slice(0,pageSize);
    return {items,next:data.length>pageSize ? items[items.length-1].id : null};
  });
}
