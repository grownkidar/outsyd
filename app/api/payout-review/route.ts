import { z } from 'zod';
import { payoutStatuses } from '@/lib/payouts';
import { authenticate } from '@/lib/server/auth';
import { answer,getOrder,RequestError } from '@/lib/server/db';
import { requireActiveMember } from '@/lib/server/member-settings';
import { manageTestTransfer,payoutReviewQueue,reviewTestPayout } from '@/lib/server/payout-requests';
import { confirmLiveTransfer,livePayoutReviewQueue,manageLiveTransfer,reviewLivePayout } from '@/lib/server/live-payout-requests';
import { paystackTestMode } from '@/lib/server/mode';
import { isFinanceReviewer } from '@/lib/server/payout-mode';
import { financePaymentReviews,reconcileTicketFinance } from '@/lib/server/ticket-finance';
import { limitRequest } from '@/lib/server/request-limits';
import { readJson } from '@/lib/server/request-body';

export function GET(request:Request) {
  return answer(async()=>{
    const did = await authenticate(request);
    await requireActiveMember(did);
    const query = new URL(request.url).searchParams;
    if (query.get('view')==='payments') {
      if (!isFinanceReviewer(did)) throw new RequestError('Finance review access is required.',403);
      return financePaymentReviews();
    }
    const status = z.enum(payoutStatuses).safeParse(query.get('status') ?? 'pending');
    const page = z.coerce.number().int().min(0).max(10000).safeParse(query.get('page') ?? '0');
    if (!status.success || !page.success) throw new RequestError('Invalid finance queue filter.',400);
    return paystackTestMode() ? payoutReviewQueue(did,status.data,page.data) : livePayoutReviewQueue(did,status.data,page.data);
  });
}

const review = z.object({id:z.uuid(),decision:z.enum(['approved','rejected']),note:z.string().trim().max(500).optional()})
  .refine(input=>input.decision==='approved' || (input.note?.length ?? 0)>=5,'Enter a reason for rejection.');
const transfer = z.object({id:z.uuid(),action:z.enum(['send','check','retry','cancel'])});
const payment = z.object({id:z.uuid(),action:z.literal('reconcile-payment')});
const approval = z.object({id:z.uuid(),action:z.literal('confirm-transfer'),otp:z.string().regex(/^\d{6}$/)});

export function POST(request:Request) {
  return answer(async()=>{
    const did = await authenticate(request);
    await requireActiveMember(did);
    const input = await readJson(request);
    const test = paystackTestMode();
    const transferApproval = approval.safeParse(input);
    if (!test && transferApproval.success) return confirmLiveTransfer(did,transferApproval.data.id,transferApproval.data.otp);
    const paymentAction = payment.safeParse(input);
    if (paymentAction.success) {
      if (!isFinanceReviewer(did)) throw new RequestError('Finance review access is required.',403);
      await limitRequest(did,'payout-bank');
      const order = await getOrder(paymentAction.data.id,undefined,paystackTestMode());
      if (!order || order.status!=='payment_review') throw new RequestError('This payment review is unavailable.',404);
      return reconcileTicketFinance(order);
    }
    const transferAction = transfer.safeParse(input);
    if (transferAction.success) return test ? manageTestTransfer(did,transferAction.data.id,transferAction.data.action)
      : manageLiveTransfer(did,transferAction.data.id,transferAction.data.action);
    const parsed = review.safeParse(input);
    if (!parsed.success) throw new RequestError(parsed.error.issues[0]?.message ?? 'Invalid payment decision.',400);
    return test ? reviewTestPayout(did,parsed.data.id,parsed.data.decision,parsed.data.note || null)
      : reviewLivePayout(did,parsed.data.id,parsed.data.decision,parsed.data.note || null);
  });
}
