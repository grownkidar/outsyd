import { z } from 'zod';
import { payoutAmountLimitKobo } from '@/lib/payouts';
import { authenticate } from '@/lib/server/auth';
import { answer,RequestError } from '@/lib/server/db';
import { requireActiveMember } from '@/lib/server/member-settings';
import { payoutBanks,payoutWorkspace,requestTestPayout,verifyPayoutDestination } from '@/lib/server/payout-requests';
import { readJson } from '@/lib/server/request-body';

const input = z.discriminatedUnion('action',[
  z.object({action:z.literal('destination'),bank:z.string().regex(/^\d{2,8}$/),accountNumber:z.string().regex(/^\d{10}$/)}),
  z.object({action:z.literal('request'),id:z.uuid(),destination:z.uuid(),amountKobo:z.number().int().min(1).max(payoutAmountLimitKobo)}),
]);

export function GET(request:Request) {
  return answer(async()=>{
    const did = await authenticate(request);
    await requireActiveMember(did);
    return new URL(request.url).searchParams.get('view')==='banks' ? payoutBanks(did) : payoutWorkspace(did);
  });
}

export function POST(request:Request) {
  return answer(async()=>{
    const did = await authenticate(request);
    await requireActiveMember(did);
    const parsed = input.safeParse(await readJson(request));
    if (!parsed.success) throw new RequestError('Check the payment request details.',400);
    const data = parsed.data;
    return data.action==='destination' ? verifyPayoutDestination(did,data.bank,data.accountNumber)
      : requestTestPayout(did,data.id,data.destination,data.amountKobo);
  });
}
