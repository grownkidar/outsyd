import 'server-only';
import { z } from 'zod';
import { db,getOrder } from './db';
import { paystackTestMode,ticketFinanceEnabled } from './mode';
import { requestPaystack } from './payments';

const ticketReference = /^outsyd-([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i;
const providerId = z.union([z.string().regex(/^[0-9]{1,30}$/),z.number().int().positive().max(Number.MAX_SAFE_INTEGER)])
  .transform(String);
const domain = z.enum(['test','live']);
const charge = z.object({ reference:z.string(),domain,currency:z.string(),amount:z.number().int().positive() });
const refund = z.object({
  id:providerId,domain,status:z.string(),transaction:providerId,
  currency:z.string(),amount:z.number().int().positive(),dispute:providerId.nullish(),
});
const dispute = z.object({
  id:providerId,domain,status:z.string(),transaction:charge,
  resolution:z.string().nullish(),refund_amount:z.number().int().nonnegative().nullish(),
});
const notice = z.object({
  id:providerId.nullish(),transaction_reference:z.string().nullish(),
  transaction:z.union([z.object({reference:z.string().nullish()}),providerId]).nullish(),
});

export async function handleTicketFinanceNotice(event:{event:string;data?:unknown}) {
  const isRefund = event.event==='refund.processed';
  const isDispute = event.event==='charge.dispute.create' || event.event==='charge.dispute.remind' || event.event==='charge.dispute.resolve';
  if (!isRefund && !isDispute) return false;

  const parsed = notice.safeParse(event.data);
  if (!parsed.success) return false;
  const hint = parsed.data.transaction_reference ?? (typeof parsed.data.transaction==='object' ? parsed.data.transaction?.reference : undefined);
  const hintedId = hint?.match(ticketReference)?.[1];
  if (hint && !hintedId) return false;
  const hintedOrder = hintedId ? await getOrder(hintedId) : null;
  if (hintedId && !hintedOrder?.ticket_finance_policy) return true;
  if (!hintedId && !ticketFinanceEnabled()) return false;
  const id = parsed.data.id;
  if (!id) {
    if (hintedOrder) throw new Error('Ticket finance notice is missing its Paystack ID.');
    return false;
  }

  const data = isRefund
    ? refund.parse(await requestPaystack<unknown>('refund/'+id))
    : dispute.parse(await requestPaystack<unknown>('dispute/'+id));
  const transaction = typeof data.transaction==='string'
    ? charge.parse(await requestPaystack<unknown>('transaction/'+data.transaction))
    : data.transaction;
  const orderId = transaction.reference.match(ticketReference)?.[1];
  if (!orderId) {
    if (hintedOrder) throw new Error('Ticket finance notice has a different transaction reference.');
    return false;
  }
  if (hintedId && hintedId!==orderId) throw new Error('Ticket finance notice has a different order reference.');
  const order = hintedOrder ?? await getOrder(orderId);
  if (!order?.ticket_finance_policy) return true;

  const environment = paystackTestMode() ? 'test' : 'live';
  if (data.id!==id || data.domain!==environment || transaction.domain!==environment || transaction.currency!=='NGN'
    || transaction.amount!==order.price_kobo || (order.method!=='card' && order.method!=='bank_transfer')) {
    throw new Error('Paystack adjustment does not match the ticket payment.');
  }

  const args = {p_id:order.id,p_domain:environment,p_ref:'paystack:'+transaction.reference};
  if ('amount' in data) {
    if (data.status!=='processed') throw new Error('Ticket refund is awaiting provider confirmation.');
    if (data.currency!=='NGN') throw new Error('Ticket refund currency does not match the charge.');
    const {error} = await db().rpc('outsyd_record_ticket_refund',{
      ...args,p_refund_id:id,p_amount_kobo:data.amount,p_dispute_id:data.dispute ?? null,
    });
    if (error) throw error;
  } else {
    const refundAmount = data.status==='resolved' && data.resolution==='merchant-accepted' ? data.refund_amount ?? 0 : 0;
    const declined = data.status==='resolved' && data.resolution==='declined';
    const kind = refundAmount>0 ? 'dispute_refund_pending' : declined ? 'dispute_closed' : 'dispute_open';
    const {error} = await db().rpc('outsyd_record_ticket_dispute',{
      ...args,p_dispute_id:id,p_kind:kind,p_amount_kobo:refundAmount,
    });
    if (error) throw error;
  }
  return true;
}
