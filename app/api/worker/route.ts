import { timingSafeEqual } from 'node:crypto';
import { answer, db, RequestError, required, type Order } from '@/lib/server/db';
import { runMint } from '@/lib/server/mint';
import { verifyPayment } from '@/lib/server/payments';
import { runTransfer } from '@/lib/server/ticket-transfers';
import { reconcileProBilling } from '@/lib/server/pro-billing';

export const maxDuration = 60;

export function POST(request: Request) {
  return answer(async () => {
    const actual = Buffer.from(request.headers.get('authorization') ?? '');
    const expected = Buffer.from('Bearer '+required('CRON_SECRET'));
    if (actual.length !== expected.length || !timingSafeEqual(actual,expected)) throw new RequestError('Unauthorized.',401);
    const database = db();
    const {data,error} = await database.from('orders').select('*').eq('status','pending')
      .or('checkout_url.not.is.null,submitted_hash.not.is.null')
      .gt('created_at',new Date(Date.now()-7*86400000).toISOString())
      .order('last_checked_at',{ascending:true,nullsFirst:true}).order('created_at').limit(6);
    if (error) throw error;
    const [payments] = await Promise.all([Promise.allSettled((data as Order[]).map(async (item) => {
      const { error: writeError } = await database.from('orders').update({last_checked_at:new Date().toISOString()}).eq('id',item.id);
      if (writeError) throw writeError;
      return verifyPayment(item);
    })),reconcileProBilling().catch(()=>console.error('Outsyd could not reconcile Pro billing.'))]);
    const transfer = await runTransfer().catch((cause:unknown)=>{
      console.error('Outsyd transfer job failed',cause instanceof Error ? cause.name : 'unknown error');
      return 'retrying';
    });
    return {
      checked: payments.length,
      verificationErrors: payments.filter((item) => item.status === 'rejected').length,
      mint: await runMint(),
      transfer,
    };
  });
}
