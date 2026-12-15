import { z } from 'zod';
import { payoutStatuses } from '@/lib/payouts';
import { authenticate } from '@/lib/server/auth';
import { answer,RequestError } from '@/lib/server/db';
import { requireActiveMember } from '@/lib/server/member-settings';
import { manageTestTransfer,payoutReviewQueue,reviewTestPayout } from '@/lib/server/payout-requests';
import { readJson } from '@/lib/server/request-body';

export function GET(request:Request) {
  return answer(async()=>{
    const did = await authenticate(request);
    await requireActiveMember(did);
    const query = new URL(request.url).searchParams;
    const status = z.enum(payoutStatuses).safeParse(query.get('status') ?? 'pending');
    const page = z.coerce.number().int().min(0).max(10000).safeParse(query.get('page') ?? '0');
    if (!status.success || !page.success) throw new RequestError('Invalid finance queue filter.',400);
    return payoutReviewQueue(did,status.data,page.data);
  });
}

const review = z.object({id:z.uuid(),decision:z.enum(['approved','rejected']),note:z.string().trim().max(500).optional()})
  .refine(input=>input.decision==='approved' || (input.note?.length ?? 0)>=5,'Enter a reason for rejection.');
const transfer = z.object({id:z.uuid(),action:z.enum(['send','check','retry','cancel'])});

export function POST(request:Request) {
  return answer(async()=>{
    const did = await authenticate(request);
    await requireActiveMember(did);
    const input = await readJson(request);
    const transferAction = transfer.safeParse(input);
    if (transferAction.success) return manageTestTransfer(did,transferAction.data.id,transferAction.data.action);
    const parsed = review.safeParse(input);
    if (!parsed.success) throw new RequestError(parsed.error.issues[0]?.message ?? 'Invalid payment decision.',400);
    return reviewTestPayout(did,parsed.data.id,parsed.data.decision,parsed.data.note || null);
  });
}
