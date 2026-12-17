import 'server-only';
import { z } from 'zod';
import { db,getOrder,RequestError,type Order } from './db';
import { paystackTestMode,ticketFinanceEnabled } from './mode';
import { requestPaystack,requestPaystackResponse,verifyPayment } from './payments';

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
const transactionDetails = charge.extend({id:providerId,status:z.string(),channel:z.string(),fees:z.number().int().nonnegative().nullish()});
const settlement = z.object({id:providerId,domain:z.literal('live'),currency:z.literal('NGN'),status:z.literal('success'),
  settlement_date:z.iso.datetime(),updatedAt:z.iso.datetime().optional()});
const pageCount = z.object({pageCount:z.number().int().nonnegative()});
const adjustment = z.object({id:providerId,status:z.string()});

export async function handleTicketFinanceNotice(event:{event:string;data?:unknown},signal?:AbortSignal) {
  const isRefund = event.event==='refund.processed';
  const isDispute = event.event==='charge.dispute.create' || event.event==='charge.dispute.remind' || event.event==='charge.dispute.resolve';
  if (!isRefund && !isDispute) return false;

  const parsed = notice.safeParse(event.data);
  if (!parsed.success) return false;
  const hint = parsed.data.transaction_reference ?? (typeof parsed.data.transaction==='object' ? parsed.data.transaction?.reference : undefined);
  const hintedId = hint?.match(ticketReference)?.[1];
  if (hint && !hintedId) return false;
  const hintedOrder = hintedId ? await getOrder(hintedId) : null;
  if (hintedId && !hintedOrder) return true;
  if (!hintedId && !ticketFinanceEnabled()) return false;
  const id = parsed.data.id;
  if (!id) {
    if (hintedOrder) throw new Error('Ticket finance notice is missing its Paystack ID.');
    return false;
  }

  const data = isRefund
    ? refund.parse(await requestPaystack<unknown>('refund/'+id,undefined,signal))
    : dispute.parse(await requestPaystack<unknown>('dispute/'+id,undefined,signal));
  const transaction = typeof data.transaction==='string'
    ? charge.parse(await requestPaystack<unknown>('transaction/'+data.transaction,undefined,signal))
    : data.transaction;
  const orderId = transaction.reference.match(ticketReference)?.[1];
  if (!orderId) {
    if (hintedOrder) throw new Error('Ticket finance notice has a different transaction reference.');
    return false;
  }
  if (hintedId && hintedId!==orderId) throw new Error('Ticket finance notice has a different order reference.');
  const order = hintedOrder ?? await getOrder(orderId);
  if (!order) return true;

  const environment = paystackTestMode() ? 'test' : 'live';
  if (data.id!==id || data.domain!==environment || transaction.domain!==environment || transaction.currency!=='NGN'
    || transaction.amount!==order.price_kobo || (order.method!=='card' && order.method!=='bank_transfer')) {
    throw new Error('Paystack adjustment does not match the ticket payment.');
  }

  const args = {p_id:order.id,p_domain:environment,p_ref:'paystack:'+transaction.reference};
  if (!order.ticket_finance_policy) {
    const {error} = await db().rpc('outsyd_track_legacy_ticket_adjustment',{p_order:order.id,p_domain:environment,
      p_amount:transaction.amount,p_ref:args.p_ref});
    if (error) throw error;
  }
  if ('amount' in data) {
    if (data.status!=='processed') throw new Error('Ticket refund is awaiting provider confirmation.');
    if (data.currency!=='NGN') throw new Error('Ticket refund currency does not match the charge.');
    const {error} = await db().rpc('outsyd_record_ticket_refund',{
      ...args,p_refund_id:id,p_amount_kobo:data.amount,p_dispute_id:data.dispute ?? null,
    });
    if (error) throw error;
  } else {
    const refundAmount = data.status==='resolved' && data.resolution==='merchant-accepted' ? data.refund_amount ?? 0 : 0;
    const closed = data.status==='archived' || (data.status==='resolved' && data.resolution==='declined');
    const kind = refundAmount>0 ? 'dispute_refund_pending' : closed ? 'dispute_closed' : 'dispute_open';
    const {error} = await db().rpc('outsyd_record_ticket_dispute',{
      ...args,p_dispute_id:id,p_kind:kind,p_amount_kobo:refundAmount,
    });
    if (error) throw error;
  }
  return true;
}

async function syncTicketAdjustments(reference:string,transactionId:string,signal:AbortSignal) {
  const query = new URLSearchParams({transaction:transactionId,perPage:'50'});
  const [refunds,disputes] = await Promise.all(['refund','dispute'].map(endpoint=>requestPaystackResponse<unknown>(endpoint+'?'+query,undefined,signal)));
  if ([refunds,disputes].some(result=>(pageCount.safeParse(result.meta).data?.pageCount ?? 1)>1)) {
    throw new RequestError('This payment has additional adjustment pages. Finance needs to review it.',409);
  }
  for (const item of z.array(adjustment).parse(disputes.data)) {
    await handleTicketFinanceNotice({event:'charge.dispute.resolve',data:{id:item.id,transaction_reference:reference}},signal);
  }
  let pending = false;
  for (const item of z.array(adjustment).parse(refunds.data)) {
    if (item.status==='processed') {
      await handleTicketFinanceNotice({event:'refund.processed',data:{id:item.id,transaction_reference:reference}},signal);
    } else if (item.status!=='failed') pending = true;
  }
  return pending;
}

export async function reconcileTicketFinance(order:Order,signal = AbortSignal.timeout(24000)) {
  if ((order.method!=='card' && order.method!=='bank_transfer') || !order.paid_at) {
    throw new RequestError('This payment has no ticket finance record.',409);
  }
  const environment = paystackTestMode() ? 'test' : 'live';
  const reference = 'outsyd-'+order.id;
  const transaction = transactionDetails.parse(await requestPaystack('transaction/verify/'+encodeURIComponent(reference),undefined,signal));
  if (transaction.reference!==reference || transaction.status!=='success' || transaction.domain!==environment || transaction.currency!=='NGN'
    || transaction.channel!==order.method || transaction.amount!==order.price_kobo) {
    throw new RequestError('Paystack could not confirm the ticket charge for this workspace.',409);
  }
  const database = db();
  const adjustmentPending = await syncTicketAdjustments(reference,transaction.id,signal);
  const {data:position,error} = await database.from('ticket_finance_positions').select('financial_status,policy_version').eq('order_id',order.id).maybeSingle();
  if (error) throw error;
  if (!position) return {status:order.status==='payment_review' ? 'payment_review' : 'legacy_sale',adjustmentPending};
  if (environment==='live') {
    const held = await database.rpc('outsyd_live_settlement_adjustment',{p_order:order.id,p_pending:adjustmentPending});
    if (held.error) throw held.error;
  }
  if (adjustmentPending || environment==='test' || order.status!=='paid' ||
    !['awaiting_settlement','awaiting_processing_fee'].includes(position.financial_status)) return {status:position.financial_status,adjustmentPending};
  if (position.policy_version!=='ngn-ticket-commission-v1') return {status:'legacy_sale'};
  const existing = await database.from('live_ticket_settlements').select('order_id').eq('order_id',order.id).maybeSingle();
  if (existing.error) throw existing.error;
  if (existing.data) return {status:'settled'};
  if (transaction.fees==null) return {status:'awaiting_processing_fee'};
  if (position.financial_status==='awaiting_processing_fee') await verifyPayment(order);

  const from = new Date(Date.parse(order.paid_at)-86400000).toISOString();
  const query = new URLSearchParams({status:'success',from,to:new Date().toISOString(),subaccount:'none',perPage:'50'});
  const batchPage = await requestPaystackResponse<unknown>('settlement?'+query,undefined,signal);
  for (const item of z.array(z.unknown()).parse(batchPage.data).slice(0,8)) {
    const batch = settlement.safeParse(item);
    if (!batch.success) continue;
    for (let page=1;page<=3;page++) {
      const batchTx = await requestPaystackResponse<unknown>('settlement/'+batch.data.id+'/transactions?perPage=100&page='+page,undefined,signal);
      const matches = z.array(z.unknown()).parse(batchTx.data).some(item=>{
        const candidate = charge.safeParse(item);
        return candidate.success && candidate.data.reference===reference && candidate.data.domain==='live' &&
          candidate.data.amount===transaction.amount && candidate.data.currency==='NGN';
      });
      if (matches) {
        const posted = await database.rpc('outsyd_post_live_ticket_settlement',{p_order:order.id,p_batch:batch.data.id,
          p_settled:batch.data.updatedAt ?? batch.data.settlement_date,p_amount:transaction.amount,p_fee:transaction.fees});
        if (posted.error) throw posted.error;
        return {status:'settled'};
      }
      if (page>=(pageCount.safeParse(batchTx.meta).data?.pageCount ?? 1)) break;
    }
  }
  return {status:'awaiting_settlement'};
}

export async function reconcileNextTicketPayment() {
  if (!ticketFinanceEnabled()) return 'disabled';
  const {data,error} = await db().rpc('outsyd_claim_finance_check',{p_test:paystackTestMode()});
  if (error) throw error;
  const order = (data as Order[] | null)?.[0];
  if (!order) return 'idle';
  return (await reconcileTicketFinance(order,AbortSignal.timeout(16000))).status;
}

export async function financePaymentReviews(buyer?:string) {
  const {data,error} = await db().rpc('outsyd_ticket_payment_reviews',{p_domain:paystackTestMode() ? 'test' : 'live',p_buyer:buyer ?? null});
  if (error) throw error;
  return (data as {id:string;amount_kobo:number;title:string;paid_at:string;status:string}[]).map(row=>({
    id:row.id,amountKobo:row.amount_kobo,title:row.title,paidAt:row.paid_at,status:row.status,
  }));
}
