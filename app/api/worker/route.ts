import { timingSafeEqual } from 'node:crypto';
import { answer, db, RequestError, required, type Order } from '@/lib/server/db';
import { runMint } from '@/lib/server/mint';
import { configuredChain,verifyPayment } from '@/lib/server/payments';
import { runTransfer } from '@/lib/server/ticket-transfers';
import { reconcileProBilling } from '@/lib/server/pro-billing';
import { livePaystackOnBaseSepolia,paystackTestMode } from '@/lib/server/mode';
import { ticketChainMatchesMode } from '@/lib/ticket-chains';
import { reconcileNextTicketPayment } from '@/lib/server/ticket-finance';

export const maxDuration = 60;

export function POST(request: Request) {
  return answer(async () => {
    const actual = Buffer.from(request.headers.get('authorization') ?? '');
    const expected = Buffer.from('Bearer '+required('CRON_SECRET'));
    if (actual.length !== expected.length || !timingSafeEqual(actual,expected)) throw new RequestError('Unauthorized.',401);
    const chainId = configuredChain().id;
    const test = paystackTestMode();
    const requestedChain = request.headers.get('x-outsyd-worker-chain-id');
    if (requestedChain && requestedChain!==String(chainId)) throw new RequestError('Worker network does not match this deployment.',409);
    const paystackKey = process.env.PAYSTACK_SECRET_KEY?.trim() ?? '';
    if (requestedChain && (!/^sk_(test|live)_/.test(paystackKey) || !ticketChainMatchesMode(chainId,test,livePaystackOnBaseSepolia()))) {
      throw new RequestError('Worker network and Paystack mode must match.',503);
    }
    const database = db();
    const {data,error} = await database.from('orders').select('*,ticket_types!inner(events!inner(is_test))')
      .eq('status','pending').eq('chain_id',chainId).eq('ticket_types.events.is_test',test)
      .or('checkout_url.not.is.null,submitted_hash.not.is.null')
      .gt('created_at',new Date(Date.now()-7*86400000).toISOString())
      .order('last_checked_at',{ascending:true,nullsFirst:true}).order('created_at').limit(6);
    if (error) throw error;
    const [payments,,finance] = await Promise.all([Promise.allSettled((data as Order[]).map(async (item) => {
      const { error: writeError } = await database.from('orders').update({last_checked_at:new Date().toISOString()}).eq('id',item.id);
      if (writeError) throw writeError;
      return verifyPayment(item);
    })),reconcileProBilling().catch(()=>console.error('Outsyd could not reconcile Pro billing.')),
      reconcileNextTicketPayment().catch(()=> 'retrying')]);
    const transfer = await runTransfer().catch((cause:unknown)=>{
      console.error('Outsyd transfer job failed',cause instanceof Error ? cause.name : 'unknown error');
      return 'retrying';
    });
    return {
      chainId,
      checked: payments.length,
      verificationErrors: payments.filter((item) => item.status === 'rejected').length,
      finance,
      mint: await runMint(),
      transfer,
    };
  });
}
