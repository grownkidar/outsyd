import { readJson } from '@/lib/server/request-body';
import { z } from 'zod';
import { organizerDecisions,proBadgeStates } from '@/lib/organizer';
import { authenticate } from '@/lib/server/auth';
import { answer,db,RequestError } from '@/lib/server/db';
import { requireActiveMember } from '@/lib/server/member-settings';
import { proDomain } from '@/lib/server/pro-billing';
import { requireOrganizerAdmin,reviewOrganizer } from '@/lib/server/promoter-registration';
import { verificationMode } from '@/lib/server/promoter-identity';

const statuses = z.enum(['pending_review',...organizerDecisions]);
const review = z.object({
  action:z.literal('review'),did:z.string().regex(/^did:privy:[a-zA-Z0-9_-]{1,128}$/),
  decision:z.enum(organizerDecisions),note:z.string().trim().max(1000),
}).refine(input=>input.decision==='approved' || input.note.length>=5,'Add a reason for this decision.');
const settings = z.object({
  action:z.literal('settings'),graceDays:z.number().int().min(1).max(180),retryLimit:z.number().int().min(1).max(15),
  reminderDays:z.array(z.number().int().min(1).max(180)).max(12),
});
const identityAction = z.discriminatedUnion('action',[
  z.object({action:z.literal('rollout'),decision:z.enum(['launch','enforce','pause','resume']),confirmed:z.literal(true)}),
  z.object({action:z.literal('extend'),did:z.string().startsWith('did:privy:').max(150),days:z.number().int().min(1).max(90),note:z.string().trim().min(5).max(1000)}),
  z.object({action:z.literal('revoke_identity'),did:z.string().startsWith('did:privy:').max(150),note:z.string().trim().min(5).max(1000)}),
]);

async function admin(request:Request) {
  const did = await authenticate(request);
  requireOrganizerAdmin(did);
  await requireActiveMember(did);
  return did;
}

export function GET(request:Request) {
  return answer(async()=>{
    await admin(request);
    const domain = proDomain();
    const params = new URL(request.url).searchParams;
    const status = statuses.safeParse(params.get('status'));
    const plan = z.enum(['free','basic','premium']).safeParse(params.get('plan'));
    const identity = z.enum(['pending','verified','unsuccessful','technical_error','manual_review','revoked']).safeParse(params.get('identity'));
    const badge = z.enum(['none',...proBadgeStates]).safeParse(params.get('badge'));
    const deadline = z.enum(['upcoming','expired']).safeParse(params.get('deadline'));
    const page = z.coerce.number().int().min(0).max(10000).safeParse(params.get('page') ?? 0);
    if (!page.success) throw new RequestError('Invalid page.',400);
    const database = db();
    const [queue,rollout,metrics] = await Promise.all([
      database.rpc('outsyd_review_queue',{p_domain:domain,p_query:(params.get('q') ?? '').trim().slice(0,100),
        p_status:status.data ?? null,p_plan:plan.data ?? null,p_offset:page.data*25,p_identity:identity.data ?? null,
        p_badge:badge.data ?? null,p_deadline:deadline.data ?? null}),
      database.from('promoter_verification_rollout').select('phase,grace_days,retry_limit,reminder_days').single(),
      database.rpc('outsyd_promoter_admin_counts',{p_domain:domain}),
    ]);
    if (queue.error) throw queue.error;
    if (rollout.error) throw rollout.error;
    if (metrics.error) throw metrics.error;
    return {applications:queue.data,rollout:rollout.data,metrics:metrics.data,mode:verificationMode(domain),domain};
  });
}

export function POST(request:Request) {
  return answer(async()=>{
    const actor = await admin(request);
    const body = await readJson(request);
    const privileged = identityAction.safeParse(body);
    if (privileged.success) {
      if (proDomain()!=='live') throw new RequestError('Live rollout controls are available in the live workspace.',403);
      const input = privileged.data;
      const result = input.action==='rollout' ? await db().rpc('outsyd_control_verification_rollout',{
        p_actor:actor,p_action:input.decision,p_live_ready:verificationMode('live')==='live',
      }) : input.action==='extend' ? await db().rpc('outsyd_extend_verification_deadline',{
        p_actor:actor,p_did:input.did,p_days:input.days,p_note:input.note,
      }) : await db().rpc('outsyd_revoke_identity',{p_actor:actor,p_did:input.did,p_note:input.note});
      if (result.error?.code==='P0001') throw new RequestError(result.error.message,409);
      if (result.error) throw result.error;
      return {saved:true};
    }
    if (body && typeof body==='object' && 'action' in body && body.action==='settings') {
      const input = settings.safeParse(body);
      if (!input.success) throw new RequestError('Check the grace period, retry limit and reminder days.',400);
      const {graceDays,retryLimit,reminderDays} = input.data;
      const {error} = await db().rpc('outsyd_verification_settings',{p_actor:actor,p_grace:graceDays,p_retry:retryLimit,
        p_reminders:[...new Set(reminderDays)].sort((a,b)=>a-b)});
      if (error) throw error;
      return {saved:true};
    }
    const input = review.safeParse(body);
    if (!input.success) throw new RequestError(input.error.issues[0]?.message ?? 'Invalid review action.',400);
    await reviewOrganizer(actor,input.data.did,proDomain(),input.data.decision,input.data.note);
    return {saved:true};
  });
}
