import { readJson } from '@/lib/server/request-body';
import { z } from 'zod';
import { isAddress } from 'viem';
import { normalizeUsername,usernamePattern } from '@/lib/profile';
import { authenticate } from '@/lib/server/auth';
import { answer,RequestError } from '@/lib/server/db';
import { requireActiveMember } from '@/lib/server/member-settings';
import { requireCompletedProfile } from '@/lib/server/profiles';
import { queueTransfer } from '@/lib/server/ticket-transfers';

const body = z.object({
  ticketId:z.uuid(),
  recipient:z.discriminatedUnion('kind',[
    z.object({kind:z.literal('wallet'),value:z.string().trim().refine((value)=>isAddress(value))}),
    z.object({kind:z.literal('username'),value:z.string().transform(normalizeUsername).refine((value)=>usernamePattern.test(value))}),
  ]),
  message:z.string().trim().max(280).default(''),
});

export function POST(request:Request) {
  return answer(async()=>{
    const did = await authenticate(request);
    await requireActiveMember(did);
    await requireCompletedProfile(did);
    const parsed = body.safeParse(await readJson(request));
    if (!parsed.success) throw new RequestError('Check the recipient and message before continuing.',400);
    return queueTransfer(did,parsed.data.ticketId,parsed.data.recipient,parsed.data.message);
  });
}
