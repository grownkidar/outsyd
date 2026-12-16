import { readJson } from '@/lib/server/request-body';
import { z } from 'zod';
import { authenticate } from '@/lib/server/auth';
import { answer,db,RequestError } from '@/lib/server/db';
import { requireActiveMember } from '@/lib/server/member-settings';
import { manageProBilling,proDomain,proStatus,saveProDisclosure,startProCheckout,verifyProCheckout } from '@/lib/server/pro-billing';
import { submitOrganizer } from '@/lib/server/promoter-registration';
import { earlyAccessDisclosure,organizerSchema,organizerTermsVersion } from '@/lib/organizer';
import { proReferencePrefix } from '@/lib/pro-plans';
import { limitRequest } from '@/lib/server/request-limits';

const actions = z.discriminatedUnion('action',[
  z.object({action:z.literal('checkout'),plan:z.enum(['basic','premium']),cycle:z.enum(['monthly','annually']),disclosure:z.literal(earlyAccessDisclosure)}),
  z.object({action:z.literal('verify'),reference:z.string().refine((value)=>value.startsWith(proReferencePrefix) && z.uuid().safeParse(value.slice(proReferencePrefix.length)).success)}),
  z.object({action:z.literal('manage')}),
  z.object({action:z.literal('disclosure'),version:z.literal(earlyAccessDisclosure),accepted:z.boolean(),restore:z.literal(true).optional()})
    .refine(value=>!value.restore || value.accepted),
  z.object({action:z.literal('free')}),
  z.object({action:z.literal('register'),terms:z.literal(organizerTermsVersion),organizer:organizerSchema}),
]);

export function GET(request:Request) {
  return answer(async()=>{
    const did = await authenticate(request);
    await requireActiveMember(did);
    return proStatus(did);
  });
}

export function POST(request:Request) {
  return answer(async()=>{
    const did = await authenticate(request);
    await requireActiveMember(did);
    const parsed = actions.safeParse(await readJson(request));
    if (!parsed.success) throw new RequestError('Choose a valid subscription action.',400);
    const input = parsed.data;
    await limitRequest(did,input.action==='verify' ? 'payment-verify' : 'subscription');
    if (input.action==='checkout') return startProCheckout(did,input.plan,input.cycle);
    if (input.action==='manage') return manageProBilling(did);
    if (input.action==='disclosure') return saveProDisclosure(did,input.accepted,input.restore);
    if (input.action==='free') {
      const {error} = await db().rpc('outsyd_select_free_plan',{p_did:did,p_domain:proDomain()});
      if (error?.code==='P0001') throw new RequestError(error.message,409);
      if (error) throw error;
      return proStatus(did);
    }
    if (input.action==='register') {
      await submitOrganizer(did,proDomain(),input.organizer);
      return proStatus(did);
    }
    const status = await verifyProCheckout(input.reference.slice(proReferencePrefix.length),did);
    if (status==='missing') throw new RequestError('This subscription checkout was not found.',404);
    return {status,...await proStatus(did)};
  });
}
